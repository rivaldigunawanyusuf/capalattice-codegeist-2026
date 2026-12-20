/**
 * Custom UI Resolver implementing the 15 frozen CapaLattice RPC methods.
 * Returns backward-compatible superset DTOs matching @capalattice/ui contracts
 * and runs idempotent cold-start Forge SQL schema migrations automatically.
 * All caller identities for SoD checks and audit ledger entries are read
 * strictly from req.context.accountId (never from untrusted client payloads).
 */

import { randomUUID } from 'node:crypto';
import Resolver from '@forge/resolver';
import {
  classifyRiskBand,
  computeRpn,
  computeSopSha256,
  detectRecurrenceClusters,
  evaluateCapaGate,
  getAllowedNextStates,
  POLICY_PACKS,
  verifyAuditLedgerChain,
  type AiProvenanceAttestation,
  type AuditLedgerEntry,
  type CapaFsmState,
  type CapaRecord,
  type ChainVerificationReport,
  type DiscoveryMode,
  type EvidenceLatticeResponse,
  type EvidencePacket,
  type FaultTreeNode,
  type FmeaAssessment,
  type GateEvaluationResult,
  type LedgerEventType,
  type NonconformanceEvent,
  type PolicyPackId,
  type PolicyViolation,
  type RecurrenceCluster,
  type SopDriftStatus,
  type SopSnapshot,
} from '@capalattice/domain-rules';
import { runMigrationsWithExecutor } from '../db/migrations';
import { CapaRepository } from '../db/repositories';
import { createForgeSqlExecutor } from '../db/sqlClient';
import { buildEvidencePacket } from '../services/auditPackService';
import {
  createPage as createConfluencePage,
  getPageById,
  listSpacesWithPriority as listConfluenceSpaces,
  type ConfluencePage,
} from '../services/confluenceClient';
import {
  createIssue as createJiraIssue,
  listProjects as listJiraProjects,
} from '../services/jiraClient';
import {
  resetRegulatedSandbox,
  seedRegulatedSandbox,
  type SandboxConfluenceClient,
  type SandboxJiraClient,
} from '../services/seeder';
import { checkCapaSopDrift, rebaselineSopSnapshot } from '../services/sopDriftService';
import { buildEvidenceLattice } from '../services/teamworkGraphClient';

export interface ResolverContext {
  accountId?: string;
  cloudId?: string;
  license?: {
    active?: boolean;
    billingPeriod?: string;
    evaluation?: boolean;
  };
  extension?: {
    issue?: {
      id?: string;
      key?: string;
    };
    project?: {
      id?: string;
      key?: string;
    };
    content?: {
      id?: string;
      type?: string;
    };
  };
}

export interface ResolverRequest<T = Record<string, unknown>> {
  payload?: T;
  context: ResolverContext;
}

/**
 * Dual-edition license guard.
 * When app.licensing.enabled is false (Judge Edition), Forge omits context.license.
 */
export function isLicenseActive(context: ResolverContext | undefined): boolean {
  if (!context || context.license === undefined) {
    return true;
  }
  return Boolean(context.license.active);
}

export interface SeedSandboxOptionsInput {
  createLiveArtifacts?: boolean;
  createLiveAtlassianArtifacts?: boolean;
  projectKeyOverride?: string;
  spaceKeyOverride?: string;
}

export interface SeedSandboxResult {
  seeded: boolean;
  alreadySeeded: boolean;
  seedVersion: string;
  scenarioCount: number;
  capasCreated?: number;
  eventsCreated?: number;
  ledgerEntriesCreated?: number;
  liveArtifactsCreated?: number;
  warnings?: string[];
  message?: string;
}

export interface ResetSandboxResult {
  reset: boolean;
  deletedCapas: number;
  deletedEvents?: number;
  message?: string;
}

export interface PolicyPackDescriptorDto {
  id: PolicyPackId;
  name: string;
  standards: string;
  summary: string;
  defaultMaxResidualRpn: number;
  minFaultTreeDepth: number;
  minVoeWindowDays: number;
  maxResidualRpn: number;
}

export interface LinkedCapaSopRefDto {
  capaKey: string;
  title: string;
  fsmState: CapaFsmState;
  policyPackId: PolicyPackId;
  blockedByDrift: boolean;
  jiraIssueKey?: string;
}

export interface ConfluenceSopStatusResponse {
  pageId: string;
  confluencePageId: string;
  sopCode: string;
  sopTitle: string;
  baselineVersion: number;
  baselineSha256: string;
  latestVersion: number;
  latestSha256: string;
  driftStatus: SopDriftStatus;
  lastCheckedAtUtc: string;
  linkedCapas: LinkedCapaSopRefDto[];
  linkedSnapshots: Array<{ capaKey: string; snapshot: SopSnapshot }>;
  hasDrift: boolean;
}

export interface ExportAuditPacketResponse extends EvidencePacket {
  packetDigestSha256: string;
  markdown: string;
  html: string;
}

export interface UiResolverDeps {
  repo: CapaRepository;
  ensureSchema?: () => Promise<void>;
  buildLattice?: (capaKey: string) => Promise<EvidenceLatticeResponse>;
  buildPacket?: (
    repo: CapaRepository,
    capaKey: string,
    nowIsoUtc: string,
  ) => Promise<{
    packet: EvidencePacket;
    packetDigestSha256: string;
    markdown: string;
    html: string;
  }>;
  fetchConfluencePage?: (
    pageId: string,
  ) => Promise<Pick<ConfluencePage, 'id' | 'title' | 'version' | 'storageBody'>>;
  seed?: (
    repo: CapaRepository,
    actorAccountId: string,
    nowIsoUtc: string,
    options?: SeedSandboxOptionsInput,
  ) => Promise<SeedSandboxResult>;
  reset?: (repo: CapaRepository) => Promise<ResetSandboxResult>;
  now?: () => string;
}

export interface CapaDetailResponse {
  capa: CapaRecord;
  faultTree: FaultTreeNode[];
  fmeaAssessments: FmeaAssessment[];
  sopSnapshots: SopSnapshot[];
  aiProvenance: AiProvenanceAttestation[];
  auditLedger: AuditLedgerEntry[];
  allowedNextStates: CapaFsmState[];
  evidenceLattice: EvidenceLatticeResponse;
  gateEvaluation: GateEvaluationResult;
  latestGateEvaluation: GateEvaluationResult;
  integrity: ChainVerificationReport;
  discoveryMode: DiscoveryMode;
}

export interface DashboardSummaryResponse {
  isEmpty: boolean;
  projectKey?: string;
  discoveryMode: DiscoveryMode;
  totalCapas: number;
  byState: Record<CapaFsmState, number>;
  criticalRpnCount: number;
  sopDriftCount: number;
  driftedSopCount: number;
  openViolationsCount: number;
  chainValid: boolean;
  escalationClusters: RecurrenceCluster[];
  recurrenceClusters: RecurrenceCluster[];
  nonconformances: NonconformanceEvent[];
  recentLedger: AuditLedgerEntry[];
  selectedLattice?: EvidenceLatticeResponse;
  fmeaMatrix: FmeaAssessment[];
  policyPacks: PolicyPackDescriptorDto[];
  capas: CapaRecord[];
  licenseActive: boolean;
}

function getTrustedActor(context: ResolverContext | undefined): string {
  return context?.accountId?.trim() || 'system:anonymous';
}

function assertLicensed(context: ResolverContext | undefined): void {
  if (!isLicenseActive(context)) {
    throw new Error('CapaLattice license is inactive. Please activate your Marketplace license.');
  }
}

async function resolveCapaOrThrow(
  repo: CapaRepository,
  keyOrIssueKey: string | undefined,
): Promise<CapaRecord> {
  const cleaned = keyOrIssueKey?.trim();
  if (!cleaned) {
    throw new Error('capaKey or issueKey is required.');
  }
  const byCapaKey = await repo.getCapaByKey(cleaned);
  if (byCapaKey) {
    return byCapaKey;
  }
  const byIssueKey = await repo.getCapaByJiraIssueKey(cleaned);
  if (byIssueKey) {
    return byIssueKey;
  }
  throw new Error(`No CAPA record found for key "${cleaned}".`);
}

function buildEmptyStateCounts(): Record<CapaFsmState, number> {
  return {
    INITIATED: 0,
    CONTAINMENT: 0,
    ROOT_CAUSE_ANALYSIS: 0,
    ACTION_PLAN: 0,
    IMPLEMENTATION: 0,
    EFFECTIVENESS_VERIFICATION: 0,
    CLOSED: 0,
  };
}

function buildPolicyPackDescriptors(): PolicyPackDescriptorDto[] {
  return (Object.keys(POLICY_PACKS) as PolicyPackId[]).map((id) => {
    const pack = POLICY_PACKS[id];
    const maxRpn = pack.rules.residualRpnMaxWithoutRiskAcceptance;
    return {
      id,
      name: pack.name,
      standards: pack.industry,
      summary: `${pack.name}: min Fault-Tree depth ${pack.rules.minFaultTreeDepth}, VoE window ${pack.rules.minVoeWindowDays}d, residual RPN ceiling ${maxRpn}.`,
      defaultMaxResidualRpn: maxRpn,
      minFaultTreeDepth: pack.rules.minFaultTreeDepth,
      minVoeWindowDays: pack.rules.minVoeWindowDays,
      maxResidualRpn: maxRpn,
    };
  });
}

function createLiveJiraAdapter(): SandboxJiraClient {
  return {
    listProjects: async () => {
      const projects = await listJiraProjects('app');
      return projects.map((p) => ({ key: p.key, name: p.name }));
    },
    createIssue: async (input) => {
      const created = await createJiraIssue(
        {
          projectKey: input.projectKey,
          issueTypeName: input.issueType ?? 'Task',
          summary: input.summary,
          description: input.description,
          labels: ['capalattice-sandbox'],
        },
        'app',
      );
      return { id: created.id, key: created.key };
    },
  };
}

function createLiveConfluenceAdapter(): SandboxConfluenceClient {
  const resolveSpaces = async () => {
    try {
      const userSpaces = await listConfluenceSpaces('user');
      if (userSpaces.length > 0) return userSpaces;
    } catch {
      // Fall back to app-context space listing when user scope is unavailable.
    }
    return listConfluenceSpaces('app');
  };

  return {
    listSpaces: async () => {
      const spaces = await resolveSpaces();
      return spaces.map((s) => ({ id: s.id, key: s.key, name: s.name }));
    },
    createPage: async (input) => {
      let spaceId = input.spaceId;
      if (!spaceId && input.spaceKey) {
        const spaces = await resolveSpaces();
        spaceId = spaces.find((s) => s.key === input.spaceKey)?.id;
      }
      if (!spaceId) {
        throw new Error('Could not resolve Confluence spaceId for sandbox page creation.');
      }

      const attemptCreate = async (title: string, authMode: 'user' | 'app') =>
        createConfluencePage(
          {
            spaceId,
            title,
            storageBody: input.bodyHtml,
            status: 'current',
          },
          authMode,
        );

      const attemptWithDuplicateRetry = async (authMode: 'user' | 'app') => {
        try {
          return await attemptCreate(input.title, authMode);
        } catch (err) {
          const status = (err as { status?: number })?.status;
          const msg = err instanceof Error ? err.message : String(err);
          if (status === 400 && /already exists/i.test(msg)) {
            const suffix = Date.now().toString(36).slice(-4);
            return await attemptCreate(`${input.title} (${suffix})`, authMode);
          }
          throw err;
        }
      };

      try {
        const created = await attemptWithDuplicateRetry('user');
        return { id: created.id, title: created.title, version: created.version };
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 401 || status === 403 || status === 404) {
          const created = await attemptWithDuplicateRetry('app');
          return { id: created.id, title: created.title, version: created.version };
        }
        throw err;
      }
    },
  };
}

async function defaultSeedSandbox(
  repo: CapaRepository,
  actorAccountId: string,
  nowIsoUtc: string,
  options?: SeedSandboxOptionsInput,
): Promise<SeedSandboxResult> {
  const createLive = Boolean(
    options?.createLiveArtifacts ?? options?.createLiveAtlassianArtifacts,
  );
  const res = await seedRegulatedSandbox(repo, {
    actorAccountId,
    nowIsoUtc,
    createLiveAtlassianArtifacts: createLive,
    projectKeyOverride: options?.projectKeyOverride,
    spaceKeyOverride: options?.spaceKeyOverride,
    ...(createLive
      ? {
          jiraClient: createLiveJiraAdapter(),
          confluenceClient: createLiveConfluenceAdapter(),
        }
      : {}),
  });

  if (createLive && res.liveArtifacts.createdJiraIssues.length > 0) {
    // Best-effort link first created live issues to seeded CAPAs if matching order
    const seededKeys = ['CAPA-101', 'CAPA-102', 'CAPA-204'];
    for (let i = 0; i < Math.min(seededKeys.length, res.liveArtifacts.createdJiraIssues.length); i += 1) {
      const existing = await repo.getCapaByKey(seededKeys[i]);
      if (existing) {
        await repo.upsertCapa({
          ...existing,
          jiraIssueKey: res.liveArtifacts.createdJiraIssues[i],
          updatedAtUtc: nowIsoUtc,
        });
      }
    }
  }
  if (createLive && res.liveArtifacts.createdConfluencePages.length > 0) {
    const seededKeys = ['CAPA-101', 'CAPA-102', 'CAPA-204'];
    for (let i = 0; i < Math.min(seededKeys.length, res.liveArtifacts.createdConfluencePages.length); i += 1) {
      const existing = await repo.getCapaByKey(seededKeys[i]);
      if (!existing) continue;
      const snaps = await repo.listSopSnapshots(existing.id);
      if (snaps[0]) {
        const snap = snaps[0];
        const createdBodyHtml = `<p><strong>${snap.sopCode}</strong> (${existing.capaKey}) baseline v${snap.baselineVersion}.</p><p>Status: ${snap.driftStatus}</p>`;
        const liveSha = computeSopSha256(createdBodyHtml);
        if (snap.driftStatus === 'DRIFT_DETECTED') {
          await repo.upsertSopSnapshot({
            ...snap,
            confluencePageId: res.liveArtifacts.createdConfluencePages[i],
            baselineVersion: 1,
            latestVersion: 1,
            latestSha256: liveSha === snap.baselineSha256 ? snap.latestSha256 : liveSha,
            driftStatus: 'DRIFT_DETECTED',
            lastCheckedAtUtc: nowIsoUtc,
          });
        } else {
          await repo.upsertSopSnapshot({
            ...snap,
            confluencePageId: res.liveArtifacts.createdConfluencePages[i],
            baselineVersion: 1,
            latestVersion: 1,
            baselineSha256: liveSha,
            latestSha256: liveSha,
            driftStatus: 'SYNCED',
            lastCheckedAtUtc: nowIsoUtc,
          });
        }
      }
    }
  }

  return {
    seeded: res.seeded,
    alreadySeeded: res.alreadySeeded,
    seedVersion: res.seedVersion,
    scenarioCount: res.scenarioCount,
    capasCreated: res.capasSeeded,
    eventsCreated: res.nonconformanceEventsSeeded,
    ledgerEntriesCreated: res.ledgerEntriesSeeded,
    liveArtifactsCreated: res.liveArtifactsCreated,
    warnings: res.warnings,
    message: res.message,
  };
}

async function defaultResetSandbox(repo: CapaRepository): Promise<ResetSandboxResult> {
  const res = await resetRegulatedSandbox(repo);
  return {
    reset: res.reset,
    deletedCapas: res.deletedCapas,
    deletedEvents: res.deletedEvents,
    message: res.message,
  };
}

async function buildConfluenceStatus(
  repo: CapaRepository,
  pageId: string,
  nowIsoUtc: string,
): Promise<ConfluenceSopStatusResponse> {
  if (!pageId) {
    return {
      pageId: '',
      confluencePageId: '',
      sopCode: 'SOP-UNLINKED',
      sopTitle: 'No linked Confluence SOP',
      baselineVersion: 0,
      baselineSha256: '',
      latestVersion: 0,
      latestSha256: '',
      driftStatus: 'UNVERIFIED',
      lastCheckedAtUtc: nowIsoUtc,
      linkedCapas: [],
      linkedSnapshots: [],
      hasDrift: false,
    };
  }

  const snapshots = await repo.listSopSnapshotsByPageId(pageId);
  const linkedSnapshots: Array<{ capaKey: string; snapshot: SopSnapshot }> = [];
  const linkedCapas: LinkedCapaSopRefDto[] = [];
  let hasDrift = false;

  for (const snapshot of snapshots) {
    const capa = await repo.getCapaById(snapshot.capaId);
    const capaKey = capa?.capaKey ?? snapshot.capaId;
    const blockedByDrift = snapshot.driftStatus === 'DRIFT_DETECTED';
    if (blockedByDrift) {
      hasDrift = true;
    }
    linkedSnapshots.push({ capaKey, snapshot });
    linkedCapas.push({
      capaKey,
      title: capa?.title ?? snapshot.sopTitle,
      fsmState: capa?.fsmState ?? 'INITIATED',
      policyPackId: capa?.policyPackId ?? 'fda-qmsr-iso13485-capa',
      blockedByDrift,
      jiraIssueKey: capa?.jiraIssueKey,
    });
  }

  const primary = snapshots[0];
  return {
    pageId,
    confluencePageId: pageId,
    sopCode: primary?.sopCode ?? `SOP-${pageId}`,
    sopTitle: primary?.sopTitle ?? 'Unlinked Confluence Page',
    baselineVersion: primary?.baselineVersion ?? 0,
    baselineSha256: primary?.baselineSha256 ?? '',
    latestVersion: primary?.latestVersion ?? 0,
    latestSha256: primary?.latestSha256 ?? '',
    driftStatus: hasDrift ? 'DRIFT_DETECTED' : primary?.driftStatus ?? 'UNVERIFIED',
    lastCheckedAtUtc: primary?.lastCheckedAtUtc ?? nowIsoUtc,
    linkedCapas,
    linkedSnapshots,
    hasDrift,
  };
}

export function createUiResolverHandlers(deps: UiResolverDeps) {
  const {
    repo,
    ensureSchema = async () => undefined,
    buildLattice = (capaKey: string) => buildEvidenceLattice(repo, capaKey),
    buildPacket = buildEvidencePacket,
    fetchConfluencePage = (pageId: string) => getPageById(pageId, 'app'),
    seed = defaultSeedSandbox,
    reset = defaultResetSandbox,
    now = () => new Date().toISOString(),
  } = deps;

  async function buildCapaDetailByRecord(
    capa: CapaRecord,
    actorAccountId: string,
    evaluatedAtUtc: string,
  ): Promise<CapaDetailResponse> {
    const [
      faultTree,
      fmeaAssessments,
      sopSnapshots,
      aiProvenance,
      auditLedger,
      recurrenceEvents,
      evidenceLattice,
    ] = await Promise.all([
      repo.listFaultTreeNodes(capa.id),
      repo.listFmeaAssessments(capa.id),
      repo.listSopSnapshots(capa.id),
      repo.listAiProvenance(capa.id),
      repo.listAuditLedger(capa.id),
      repo.listNonconformanceEvents(),
      buildLattice(capa.capaKey),
    ]);

    const allowedNextStates = getAllowedNextStates(capa.fsmState);
    const targetState = allowedNextStates[0] ?? capa.fsmState;
    const gateEvaluation = evaluateCapaGate({
      capa,
      toState: targetState,
      faultTreeNodes: faultTree,
      fmeaAssessments,
      sopSnapshots,
      aiProvenance,
      recurrenceEvents,
      actorAccountId,
      evaluatedAtUtc,
    });
    const integrity = verifyAuditLedgerChain(capa.capaKey, auditLedger, undefined, evaluatedAtUtc);

    return {
      capa,
      faultTree,
      fmeaAssessments,
      sopSnapshots,
      aiProvenance,
      auditLedger,
      allowedNextStates,
      evidenceLattice,
      gateEvaluation,
      latestGateEvaluation: gateEvaluation,
      integrity,
      discoveryMode: evidenceLattice.discoveryMode,
    };
  }

  return {
    async getDashboardSummary(
      req: ResolverRequest<{ projectKey?: string }>,
    ): Promise<DashboardSummaryResponse> {
      await ensureSchema();
      assertLicensed(req.context);
      const evaluatedAtUtc = now();
      const actorAccountId = getTrustedActor(req.context);
      const projectFiltered = req.payload?.projectKey
        ? await repo.listCapas(req.payload.projectKey)
        : [];
      const allCapas = await repo.listCapas();
      // Show all tenant CAPAs when project filter is empty OR when sandbox spans multiple verticals (MED + PAY)
      const hasSandboxAcrossProjects =
        allCapas.length > projectFiltered.length && allCapas.some((c) => c.isSandboxSeed);
      const capas =
        projectFiltered.length > 0 && !hasSandboxAcrossProjects
          ? projectFiltered
          : allCapas;
      const events = await repo.listNonconformanceEvents();
      const recurrenceClusters = detectRecurrenceClusters(events, evaluatedAtUtc);
      const escalationClusters = recurrenceClusters.filter((c) => c.escalationRequired);

      const byState = buildEmptyStateCounts();
      let criticalRpnCount = 0;
      let sopDriftCount = 0;
      let openViolationsCount = 0;
      let chainValid = true;
      const allLedger: AuditLedgerEntry[] = [];
      const fmeaMatrix: FmeaAssessment[] = [];

      for (const capa of capas) {
        byState[capa.fsmState] = (byState[capa.fsmState] ?? 0) + 1;
        const effectiveRpn = capa.residualRpn ?? capa.initialRpn;
        if (effectiveRpn >= 200) {
          criticalRpnCount += 1;
        }
        const [faultTree, fmea, sops, aiProv, ledger] = await Promise.all([
          repo.listFaultTreeNodes(capa.id),
          repo.listFmeaAssessments(capa.id),
          repo.listSopSnapshots(capa.id),
          repo.listAiProvenance(capa.id),
          repo.listAuditLedger(capa.id),
        ]);
        sopDriftCount += sops.filter((s) => s.driftStatus === 'DRIFT_DETECTED').length;
        fmeaMatrix.push(...fmea);
        allLedger.push(...ledger);

        if (ledger.length > 0) {
          const check = verifyAuditLedgerChain(capa.capaKey, ledger, undefined, evaluatedAtUtc);
          if (!check.chainValid) {
            chainValid = false;
          }
        }

        const nextStates = getAllowedNextStates(capa.fsmState);
        const evalResult = evaluateCapaGate({
          capa,
          toState: nextStates[0] ?? capa.fsmState,
          faultTreeNodes: faultTree,
          fmeaAssessments: fmea,
          sopSnapshots: sops,
          aiProvenance: aiProv,
          recurrenceEvents: events,
          actorAccountId,
          evaluatedAtUtc,
        });
        openViolationsCount += evalResult.violations.filter((v) => v.severity === 'BLOCK').length;
      }

      const recentLedger = allLedger
        .slice()
        .sort((a, b) => Date.parse(b.recordedAtUtc) - Date.parse(a.recordedAtUtc))
        .slice(0, 25);

      const selectedLattice =
        capas.length > 0 ? await buildLattice(capas[0].capaKey) : undefined;
      const discoveryMode: DiscoveryMode =
        selectedLattice?.discoveryMode ?? 'rest-sql-fallback';

      return {
        isEmpty: capas.length === 0 && events.length === 0,
        projectKey: req.payload?.projectKey ?? req.context.extension?.project?.key,
        discoveryMode,
        totalCapas: capas.length,
        byState,
        criticalRpnCount,
        sopDriftCount,
        driftedSopCount: sopDriftCount,
        openViolationsCount,
        chainValid,
        escalationClusters,
        recurrenceClusters,
        nonconformances: events,
        recentLedger,
        selectedLattice,
        fmeaMatrix,
        policyPacks: buildPolicyPackDescriptors(),
        capas,
        licenseActive: isLicenseActive(req.context),
      };
    },

    async getCapaDetail(
      req: ResolverRequest<{ capaKey?: string; issueKey?: string }>,
    ): Promise<CapaDetailResponse> {
      await ensureSchema();
      assertLicensed(req.context);
      const explicitKey = req.payload?.capaKey ?? req.payload?.issueKey;
      const key = explicitKey ?? req.context.extension?.issue?.key;
      let capa: CapaRecord;
      try {
        capa = await resolveCapaOrThrow(repo, key);
      } catch (err) {
        // On an unlinked Jira issue in Issue Panel, fall back cleanly to the first CAPA if one exists
        const all = await repo.listCapas();
        if (all.length === 0) {
          throw err;
        }
        capa = all[0];
      }
      return buildCapaDetailByRecord(capa, getTrustedActor(req.context), now());
    },

    async evaluateCapaGate(
      req: ResolverRequest<{ capaKey?: string; issueKey?: string; toState?: CapaFsmState }>,
    ): Promise<GateEvaluationResult> {
      await ensureSchema();
      assertLicensed(req.context);
      const capa = await resolveCapaOrThrow(
        repo,
        req.payload?.capaKey ?? req.payload?.issueKey ?? req.context.extension?.issue?.key,
      );
      const actorAccountId = getTrustedActor(req.context);
      const allowedNext = getAllowedNextStates(capa.fsmState);
      const toState = req.payload?.toState ?? allowedNext[0] ?? capa.fsmState;
      const evaluatedAtUtc = now();

      const [faultTreeNodes, fmeaAssessments, sopSnapshots, aiProvenance, recurrenceEvents] =
        await Promise.all([
          repo.listFaultTreeNodes(capa.id),
          repo.listFmeaAssessments(capa.id),
          repo.listSopSnapshots(capa.id),
          repo.listAiProvenance(capa.id),
          repo.listNonconformanceEvents(),
        ]);

      const result = evaluateCapaGate({
        capa,
        toState,
        faultTreeNodes,
        fmeaAssessments,
        sopSnapshots,
        aiProvenance,
        recurrenceEvents,
        actorAccountId,
        evaluatedAtUtc,
      });

      await repo.addPolicyEvaluation({
        id: randomUUID(),
        capaId: capa.id,
        policyPackId: result.policyPackId,
        fromState: result.fromState,
        toState: result.toState,
        allowed: result.allowed,
        violations: result.violations,
        actorAccountId,
        evaluatedAtUtc,
      });

      return result;
    },

    async saveFaultTreeNodes(
      req: ResolverRequest<{
        capaKey?: string;
        nodes?: Array<Partial<FaultTreeNode> & Pick<FaultTreeNode, 'nodeCode' | 'nodeCategory' | 'label' | 'isActionable'>>;
        rootCauseSummary?: string;
      }>,
    ): Promise<CapaDetailResponse & { capaKey: string }> {
      await ensureSchema();
      assertLicensed(req.context);
      const capa = await resolveCapaOrThrow(repo, req.payload?.capaKey);
      const actorAccountId = getTrustedActor(req.context);
      const updatedAtUtc = now();
      const rawNodes = req.payload?.nodes ?? [];

      const normalizedNodes: FaultTreeNode[] = rawNodes.map((node) => ({
        id: node.id?.trim() || randomUUID(),
        capaId: capa.id,
        parentNodeId: node.parentNodeId ?? undefined,
        nodeCode: node.nodeCode,
        nodeCategory: node.nodeCategory,
        label: node.label,
        isActionable: Boolean(node.isActionable),
        linkedTaskKey: node.linkedTaskKey,
        createdAtUtc: node.createdAtUtc ?? updatedAtUtc,
      }));

      await repo.replaceFaultTreeNodes(capa.id, normalizedNodes);
      const updatedCapa =
        (await repo.updateCapaState(capa.id, capa.fsmState, {
          ...(typeof req.payload?.rootCauseSummary === 'string'
            ? { rootCauseSummary: req.payload.rootCauseSummary }
            : {}),
          updatedAtUtc,
        })) ?? {
          ...capa,
          ...(typeof req.payload?.rootCauseSummary === 'string'
            ? { rootCauseSummary: req.payload.rootCauseSummary }
            : {}),
          updatedAtUtc,
        };

      await repo.appendLedgerEvent({
        id: randomUUID(),
        capaId: capa.id,
        eventType: 'FAULT_TREE_UPDATED',
        actorAccountId,
        payload: {
          capaKey: capa.capaKey,
          nodeCount: normalizedNodes.length,
          hasRootCauseSummary: typeof req.payload?.rootCauseSummary === 'string',
        },
        recordedAtUtc: updatedAtUtc,
      });

      const detail = await buildCapaDetailByRecord(updatedCapa, actorAccountId, updatedAtUtc);
      return { ...detail, capaKey: capa.capaKey };
    },

    async saveFmeaAssessment(
      req: ResolverRequest<{
        capaKey?: string;
        phase?: 'INITIAL' | 'RESIDUAL';
        failureModeCode?: string;
        severity?: number;
        occurrence?: number;
        detectability?: number;
        rationale?: string;
      }>,
    ): Promise<CapaDetailResponse & { assessment: FmeaAssessment }> {
      await ensureSchema();
      assertLicensed(req.context);
      const capa = await resolveCapaOrThrow(repo, req.payload?.capaKey);
      const actorAccountId = getTrustedActor(req.context);
      const phase = req.payload?.phase ?? 'RESIDUAL';
      const severity = Number(req.payload?.severity);
      const occurrence = Number(req.payload?.occurrence);
      const detectability = Number(req.payload?.detectability);
      const failureModeCode = req.payload?.failureModeCode?.trim() || 'FM-UNSPECIFIED';

      const rpn = computeRpn(severity, occurrence, detectability);
      const riskBand = classifyRiskBand(rpn);
      const assessedAtUtc = now();

      const assessment: FmeaAssessment = {
        id: randomUUID(),
        capaId: capa.id,
        phase,
        failureModeCode,
        severity,
        occurrence,
        detectability,
        rpn,
        riskBand,
        rationale: req.payload?.rationale,
        assessedBy: actorAccountId,
        assessedAtUtc,
      };
      await repo.addFmeaAssessment(assessment);

      let updatedCapa: CapaRecord;
      if (phase === 'INITIAL') {
        updatedCapa = { ...capa, initialRpn: rpn, updatedAtUtc: assessedAtUtc };
        await repo.upsertCapa(updatedCapa);
      } else {
        updatedCapa =
          (await repo.updateCapaState(capa.id, capa.fsmState, {
            residualRpn: rpn,
            updatedAtUtc: assessedAtUtc,
          })) ?? { ...capa, residualRpn: rpn, updatedAtUtc: assessedAtUtc };
      }

      await repo.appendLedgerEvent({
        id: randomUUID(),
        capaId: capa.id,
        eventType: 'FMEA_UPDATED',
        actorAccountId,
        payload: {
          capaKey: capa.capaKey,
          phase,
          failureModeCode,
          severity,
          occurrence,
          detectability,
          rpn,
          riskBand,
        },
        recordedAtUtc: assessedAtUtc,
      });

      const detail = await buildCapaDetailByRecord(updatedCapa, actorAccountId, assessedAtUtc);
      return { ...detail, assessment };
    },

    async transitionCapaState(
      req: ResolverRequest<{ capaKey?: string; toState?: CapaFsmState; rationale?: string }>,
    ): Promise<GateEvaluationResult & { capa: CapaRecord; evaluation: GateEvaluationResult }> {
      await ensureSchema();
      assertLicensed(req.context);
      const capa = await resolveCapaOrThrow(repo, req.payload?.capaKey);
      const toState = req.payload?.toState;
      if (!toState) {
        throw new Error('toState is required.');
      }
      const actorAccountId = getTrustedActor(req.context);
      const evaluatedAtUtc = now();

      const [faultTreeNodes, fmeaAssessments, sopSnapshots, aiProvenance, recurrenceEvents] =
        await Promise.all([
          repo.listFaultTreeNodes(capa.id),
          repo.listFmeaAssessments(capa.id),
          repo.listSopSnapshots(capa.id),
          repo.listAiProvenance(capa.id),
          repo.listNonconformanceEvents(),
        ]);

      const evaluation = evaluateCapaGate({
        capa,
        toState,
        faultTreeNodes,
        fmeaAssessments,
        sopSnapshots,
        aiProvenance,
        recurrenceEvents,
        actorAccountId,
        evaluatedAtUtc,
      });

      await repo.addPolicyEvaluation({
        id: randomUUID(),
        capaId: capa.id,
        policyPackId: evaluation.policyPackId,
        fromState: evaluation.fromState,
        toState: evaluation.toState,
        allowed: evaluation.allowed,
        violations: evaluation.violations,
        actorAccountId,
        evaluatedAtUtc,
      });

      if (!evaluation.allowed) {
        await repo.appendLedgerEvent({
          id: randomUUID(),
          capaId: capa.id,
          eventType: 'GATE_BLOCKED',
          actorAccountId,
          payload: {
            capaKey: capa.capaKey,
            fromState: evaluation.fromState,
            toState: evaluation.toState,
            violationCodes: evaluation.violations.map((v: PolicyViolation) => v.code),
          },
          recordedAtUtc: evaluatedAtUtc,
        });
        return { ...evaluation, capa, evaluation };
      }

      const updatedCapa =
        (await repo.updateCapaState(capa.id, toState, {
          updatedAtUtc: evaluatedAtUtc,
          ...(toState === 'EFFECTIVENESS_VERIFICATION' && !capa.voeStartedAtUtc
            ? { voeStartedAtUtc: evaluatedAtUtc }
            : {}),
          ...(toState === 'CLOSED' ? { qaApproverAccountId: actorAccountId } : {}),
        })) ?? {
          ...capa,
          fsmState: toState,
          updatedAtUtc: evaluatedAtUtc,
        };

      const eventType: LedgerEventType =
        toState === 'CLOSED' ? 'QA_ESIGN_APPROVED' : 'STATE_TRANSITION';

      await repo.appendLedgerEvent({
        id: randomUUID(),
        capaId: capa.id,
        eventType,
        actorAccountId,
        payload: {
          capaKey: capa.capaKey,
          fromState: capa.fsmState,
          toState,
          policyPackId: capa.policyPackId,
          ...(req.payload?.rationale ? { rationale: req.payload.rationale } : {}),
        },
        recordedAtUtc: evaluatedAtUtc,
      });

      return { ...evaluation, capa: updatedCapa, evaluation };
    },

    async promoteClusterToCapa(
      req: ResolverRequest<{
        clusterKey?: string;
        componentKey?: string;
        failureModeCode?: string;
        projectKey?: string;
        policyPackId?: PolicyPackId;
        title?: string;
      }>,
    ): Promise<{ capa: CapaRecord; capaKey: string; message: string }> {
      await ensureSchema();
      assertLicensed(req.context);
      const actorAccountId = getTrustedActor(req.context);
      const componentKey =
        req.payload?.componentKey?.trim() ||
        req.payload?.clusterKey?.split('::')[0]?.trim() ||
        'unknown-component';
      const failureModeCode =
        req.payload?.failureModeCode?.trim() ||
        req.payload?.clusterKey?.split('::')[1]?.trim() ||
        'FM-RECURRENCE';
      const projectKey =
        req.payload?.projectKey?.trim() || req.context.extension?.project?.key || 'MED';
      const policyPackId: PolicyPackId = req.payload?.policyPackId ?? 'fda-qmsr-iso13485-capa';
      const createdAtUtc = now();
      const suffix = Math.floor(Date.now() % 10000)
        .toString()
        .padStart(4, '0');
      const capa: CapaRecord = {
        id: randomUUID(),
        capaKey: `CAPA-${suffix}`,
        projectKey,
        title:
          req.payload?.title?.trim() ||
          `Recurrence escalation: ${componentKey} (${failureModeCode})`,
        componentKey,
        policyPackId,
        safetyClass: 'CLASS_B',
        fsmState: 'INITIATED',
        voeMinWindowDays: POLICY_PACKS[policyPackId].rules.minVoeWindowDays,
        investigatorAccountId: actorAccountId,
        initialRpn: 200,
        aiAssisted: false,
        isSandboxSeed: false,
        createdAtUtc,
        updatedAtUtc: createdAtUtc,
      };

      await repo.upsertCapa(capa);

      await repo.appendLedgerEvent({
        id: randomUUID(),
        capaId: capa.id,
        eventType: 'RECURRENCE_ESCALATED',
        actorAccountId,
        payload: {
          capaKey: capa.capaKey,
          componentKey,
          failureModeCode,
          clusterKey: `${componentKey}::${failureModeCode}`,
        },
        recordedAtUtc: createdAtUtc,
      });

      return {
        capa,
        capaKey: capa.capaKey,
        message: `Escalated ${componentKey} (${failureModeCode}) to ${capa.capaKey}.`,
      };
    },

    async verifySopDrift(
      req: ResolverRequest<{ capaKey?: string; confluencePageId?: string }>,
    ): Promise<
      | (CapaDetailResponse & { capaKey: string; sopSnapshots: SopSnapshot[]; driftCount: number })
      | ConfluenceSopStatusResponse
    > {
      await ensureSchema();
      assertLicensed(req.context);
      const checkedAtUtc = now();

      if (req.payload?.capaKey?.trim()) {
        const capa = await resolveCapaOrThrow(repo, req.payload.capaKey);
        const result = await checkCapaSopDrift(repo, capa.id, fetchConfluencePage, checkedAtUtc);
        const detail = await buildCapaDetailByRecord(capa, getTrustedActor(req.context), checkedAtUtc);
        return {
          ...detail,
          capaKey: capa.capaKey,
          sopSnapshots: result.snapshots,
          driftCount: result.driftedCount,
        };
      }

      const pageId =
        req.payload?.confluencePageId?.trim() || req.context.extension?.content?.id?.trim() || '';
      if (pageId) {
        const snapshots = await repo.listSopSnapshotsByPageId(pageId);
        const uniqueCapaIds = Array.from(new Set(snapshots.map((s) => s.capaId)));
        for (const capaId of uniqueCapaIds) {
          await checkCapaSopDrift(repo, capaId, fetchConfluencePage, checkedAtUtc);
        }
      }
      return buildConfluenceStatus(repo, pageId, checkedAtUtc);
    },

    async rebaselineSop(
      req: ResolverRequest<{ capaKey?: string; confluencePageId?: string }>,
    ): Promise<
      | (CapaDetailResponse & { capaKey: string; snapshot: SopSnapshot })
      | ConfluenceSopStatusResponse
    > {
      await ensureSchema();
      assertLicensed(req.context);
      const pageId =
        req.payload?.confluencePageId?.trim() || req.context.extension?.content?.id?.trim();
      if (!pageId) {
        throw new Error('confluencePageId is required.');
      }
      const actorAccountId = getTrustedActor(req.context);
      const nowIsoUtc = now();
      const page = await fetchConfluencePage(pageId);

      if (req.payload?.capaKey?.trim()) {
        const capa = await resolveCapaOrThrow(repo, req.payload.capaKey);
        const { snapshot } = await rebaselineSopSnapshot(repo, {
          capaId: capa.id,
          confluencePageId: page.id,
          sopCode: page.title.split(/\s+/)[0] || `SOP-${page.id}`,
          sopTitle: page.title,
          version: page.version,
          rawBody: page.storageBody,
          actorAccountId,
          nowIsoUtc,
        });
        const detail = await buildCapaDetailByRecord(capa, actorAccountId, nowIsoUtc);
        return { ...detail, capaKey: capa.capaKey, snapshot };
      }

      const existing = await repo.listSopSnapshotsByPageId(pageId);
      for (const snap of existing) {
        await rebaselineSopSnapshot(repo, {
          snapshotId: snap.id,
          capaId: snap.capaId,
          confluencePageId: page.id,
          sopCode: snap.sopCode,
          sopTitle: page.title || snap.sopTitle,
          version: page.version,
          rawBody: page.storageBody,
          actorAccountId,
          nowIsoUtc,
        });
      }
      return buildConfluenceStatus(repo, pageId, nowIsoUtc);
    },

    async verifyAuditChain(
      req: ResolverRequest<{ capaKey?: string }>,
    ): Promise<ChainVerificationReport> {
      await ensureSchema();
      assertLicensed(req.context);
      const capa = await resolveCapaOrThrow(repo, req.payload?.capaKey);
      const entries = await repo.listAuditLedger(capa.id);
      return verifyAuditLedgerChain(capa.capaKey, entries, undefined, now());
    },

    async exportAuditPacket(
      req: ResolverRequest<{ capaKey?: string }>,
    ): Promise<ExportAuditPacketResponse> {
      await ensureSchema();
      assertLicensed(req.context);
      const capa = await resolveCapaOrThrow(repo, req.payload?.capaKey);
      const built = await buildPacket(repo, capa.capaKey, now());
      return {
        ...built.packet,
        packetDigestSha256: built.packetDigestSha256,
        markdown: built.markdown,
        html: built.html,
      };
    },

    async seedSandbox(
      req: ResolverRequest<SeedSandboxOptionsInput>,
    ): Promise<SeedSandboxResult> {
      await ensureSchema();
      assertLicensed(req.context);
      const actorAccountId = getTrustedActor(req.context);
      const projectKeyOverride =
        req.payload?.projectKeyOverride ?? req.context.extension?.project?.key;
      return seed(repo, actorAccountId, now(), {
        ...req.payload,
        projectKeyOverride,
      });
    },

    async resetSandbox(
      req: ResolverRequest<Record<string, unknown>>,
    ): Promise<ResetSandboxResult> {
      await ensureSchema();
      assertLicensed(req.context);
      return reset(repo);
    },

    async getConfluenceSopStatus(
      req: ResolverRequest<{ confluencePageId?: string }>,
    ): Promise<ConfluenceSopStatusResponse> {
      await ensureSchema();
      assertLicensed(req.context);
      const pageId =
        req.payload?.confluencePageId?.trim() || req.context.extension?.content?.id?.trim() || '';
      return buildConfluenceStatus(repo, pageId, now());
    },

    async getValidatorConfigDefaults(): Promise<{
      policyPackId: PolicyPackId;
      targetState: CapaFsmState;
      maxResidualRpn: number;
      blockHumanErrorRca: boolean;
      blockSopDrift: boolean;
      requireAiProvenance: boolean;
      minFaultTreeDepth: number;
      defaultPolicyPackId: PolicyPackId;
      policyPacks: Array<{
        id: PolicyPackId;
        name: string;
        minVoeWindowDays: number;
        maxResidualRpn: number;
      }>;
      defaults: {
        policyPackId: PolicyPackId;
        maxResidualRpn: number;
        enforceAntiHumanError: boolean;
        blockOnSopDrift: boolean;
        requireAiProvenance: boolean;
      };
    }> {
      const defaultPack = POLICY_PACKS['fda-qmsr-iso13485-capa'];
      const policyPacks = (Object.keys(POLICY_PACKS) as PolicyPackId[]).map((id) => ({
        id,
        name: POLICY_PACKS[id].name,
        minVoeWindowDays: POLICY_PACKS[id].rules.minVoeWindowDays,
        maxResidualRpn: POLICY_PACKS[id].rules.residualRpnMaxWithoutRiskAcceptance,
      }));

      return {
        policyPackId: 'fda-qmsr-iso13485-capa',
        targetState: 'CLOSED',
        maxResidualRpn: defaultPack.rules.residualRpnMaxWithoutRiskAcceptance,
        blockHumanErrorRca: true,
        blockSopDrift: true,
        requireAiProvenance: true,
        minFaultTreeDepth: defaultPack.rules.minFaultTreeDepth,
        defaultPolicyPackId: 'fda-qmsr-iso13485-capa',
        policyPacks,
        defaults: {
          policyPackId: 'fda-qmsr-iso13485-capa',
          maxResidualRpn: defaultPack.rules.residualRpnMaxWithoutRiskAcceptance,
          enforceAntiHumanError: true,
          blockOnSopDrift: true,
          requireAiProvenance: true,
        },
      };
    },
  };
}

function buildBoundResolver() {
  const resolver = new Resolver();
  let cachedHandlers: ReturnType<typeof createUiResolverHandlers> | null = null;
  let schemaPromise: Promise<void> | null = null;

  const getHandlers = () => {
    if (!cachedHandlers) {
      const executor = createForgeSqlExecutor();
      const repo = new CapaRepository(executor);
      const ensureSchema = async () => {
        if (!schemaPromise) {
          schemaPromise = runMigrationsWithExecutor(executor)
            .then(() => undefined)
            .catch((err) => {
              schemaPromise = null;
              throw err;
            });
        }
        await schemaPromise;
      };
      cachedHandlers = createUiResolverHandlers({ repo, ensureSchema });
    }
    return cachedHandlers;
  };

  const methodNames: Array<keyof ReturnType<typeof createUiResolverHandlers>> = [
    'getDashboardSummary',
    'getCapaDetail',
    'evaluateCapaGate',
    'saveFaultTreeNodes',
    'saveFmeaAssessment',
    'transitionCapaState',
    'promoteClusterToCapa',
    'verifySopDrift',
    'rebaselineSop',
    'verifyAuditChain',
    'exportAuditPacket',
    'seedSandbox',
    'resetSandbox',
    'getConfluenceSopStatus',
    'getValidatorConfigDefaults',
  ];

  for (const name of methodNames) {
    resolver.define(name, async (req) => {
      const handlers = getHandlers();
      return (handlers[name] as (r: ResolverRequest) => Promise<unknown>)(req);
    });
  }

  return resolver.getDefinitions();
}

export const resolverHandler = buildBoundResolver();
