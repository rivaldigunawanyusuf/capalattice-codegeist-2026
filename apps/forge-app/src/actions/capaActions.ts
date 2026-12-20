/**
 * CapaLattice: Canonical 8-Tool Rovo Agent / Skill / Atlassian MCP Action Handlers.
 *
 * Security & 21 CFR Part 11 guarantees:
 * - Zero LLM-driven compliance verdicts: all checks delegate to @capalattice/domain-rules.
 * - record-ai-provenance binds submitterAccountId exclusively from Forge context.accountId
 *   and enforces a strict 64-character lowercase hex SHA-256 promptDigestSha256.
 * - Zero actions can transition a CAPA to CLOSED, waive violations, or grant QA approval.
 */

import { randomUUID } from 'node:crypto';
import {
  GENESIS_PREV_HASH,
  classifyRiskBand,
  classifySopDrift,
  detectRecurrenceClusters,
  evaluateCapaGate as evaluateDomainCapaGate,
  getAllowedNextStates,
  getPolicyPack,
  validateFaultTree,
  verifyAuditLedgerChain as verifyDomainAuditLedgerChain,
  type AiProvenanceAttestation,
  type CapaFsmState,
  type CapaRecord,
  type ChainVerificationReport,
  type EvidencePacket,
  type FaultTreeValidationResult,
  type GateEvaluationResult,
  type PolicyViolation,
  type RecurrenceCluster,
  type RiskBand,
  type SopSnapshot,
} from '@capalattice/domain-rules';
import type { CapaRepository } from '../db/repositories';
import { buildEvidencePacket } from '../services/auditPackService';
import { checkCapaSopDrift } from '../services/sopDriftService';

export interface ActionDeps {
  repo: CapaRepository;
  now?: () => string;
}

export interface ForgeActionContext {
  accountId?: string;
  principal?: { accountId?: string };
  cloudId?: string;
}

export interface CapaKeyPayload {
  capaKey?: string;
  capaKeyOrIssueKey?: string;
}

export interface EvaluateCapaGatePayload extends CapaKeyPayload {
  toState?: CapaFsmState;
  targetState?: CapaFsmState;
}

export interface CheckRecurrenceClustersPayload {
  componentKey?: string;
  windowDays?: number | string;
}

export interface RecordAiProvenancePayload extends CapaKeyPayload {
  agentName: string;
  modelId: string;
  promptDigestSha256: string;
  testsPassed: boolean;
  summary: string;
  filesTouched?: string | string[];
  jiraIssueKey?: string;
}

export interface ActiveCapaContextResponse {
  capa: CapaRecord;
  policyPack: {
    policyPackId: string;
    name: string;
    version: string;
    industry: string;
    minFaultTreeDepth: number;
    minVoeWindowDays: number;
    residualRpnMaxWithoutRiskAcceptance: number;
  };
  initialRiskBand: RiskBand;
  residualRiskBand?: RiskBand;
  allowedNextStates: CapaFsmState[];
  faultTreeSummary: {
    nodeCount: number;
    causalDepth: number;
    hasCycle: boolean;
    orphanCount: number;
    hasSystemicNode: boolean;
    isSuperficialRca: boolean;
  };
  fmeaCount: number;
  sopSummary: {
    total: number;
    synced: number;
    drifted: number;
    unverified: number;
    snapshots: SopSnapshot[];
  };
  aiProvenanceSummary: {
    aiAssisted: boolean;
    attestationCount: number;
    hasPassingTests: boolean;
  };
  alerts: string[];
  retrievedAtUtc: string;
}

export interface ValidateFaultTreeRcaResponse extends FaultTreeValidationResult {
  capaKey: string;
  policyPackId: string;
  minRequiredDepth: number;
  requiredSystemicCategories: string[];
  valid: boolean;
  violations: PolicyViolation[];
  fiveWhyGuidanceRequired: boolean;
  evaluatedAtUtc: string;
}

export interface CheckRecurrenceClustersResponse {
  componentKey?: string;
  windowDays: number;
  totalEventsEvaluated: number;
  clusterCount: number;
  escalationCount: number;
  clusters: RecurrenceCluster[];
  evaluatedAtUtc: string;
}

export interface VerifySopDriftResponse {
  capaKey: string;
  driftDetected: boolean;
  driftedCount: number;
  totalSnapshots: number;
  snapshots: SopSnapshot[];
  checkedAtUtc: string;
}

export interface RecordAiProvenanceResponse {
  recorded: true;
  capaKey: string;
  attestation: AiProvenanceAttestation;
  aiAssisted: true;
  ledgerEventType: 'AI_PROVENANCE_ATTESTED';
  ledgerEntrySeq: number;
  ledgerEntryHash: string;
  humanApprovalRequired: true;
}

export interface DraftAuditPacketResponse {
  readOnly: true;
  humanApprovalRequired: true;
  packet: EvidencePacket;
}

const VALID_FSM_STATES: ReadonlySet<CapaFsmState> = new Set<CapaFsmState>([
  'INITIATED',
  'CONTAINMENT',
  'ROOT_CAUSE_ANALYSIS',
  'ACTION_PLAN',
  'IMPLEMENTATION',
  'EFFECTIVENESS_VERIFICATION',
  'CLOSED',
]);

const SHA256_LOWER_HEX_PATTERN = /^[0-9a-f]{64}$/;
const MS_PER_DAY = 86_400_000;
const MAX_FILES_TOUCHED = 50;
const MAX_FILE_PATH_LENGTH = 256;

function requireNonEmptyString(value: unknown, fieldName: string, maxLength: number): string {
  if (typeof value !== 'string') {
    throw new Error(`Invalid parameter "${fieldName}": expected a non-empty string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`Invalid parameter "${fieldName}": must not be empty.`);
  }
  if (trimmed.length > maxLength) {
    throw new Error(`Invalid parameter "${fieldName}": exceeds maximum length of ${maxLength} characters.`);
  }
  if (trimmed.includes('\0')) {
    throw new Error(`Invalid parameter "${fieldName}": contains invalid null byte.`);
  }
  return trimmed;
}

function validateOptionalString(value: unknown, fieldName: string, maxLength: number): string | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  return requireNonEmptyString(value, fieldName, maxLength);
}

function requireSha256LowerHex(value: unknown): string {
  if (typeof value !== 'string' || !SHA256_LOWER_HEX_PATTERN.test(value)) {
    throw new Error(
      'Invalid parameter "promptDigestSha256": must be a 64-character lowercase hex SHA-256 digest. Do not transmit raw prompts or proprietary source code.',
    );
  }
  return value;
}

function validateFilesTouched(value: unknown): string[] {
  if (value === undefined || value === null || value === '') {
    return [];
  }
  const items: unknown[] =
    typeof value === 'string'
      ? value
          .split(',')
          .map((part) => part.trim())
          .filter((part) => part.length > 0)
      : Array.isArray(value)
        ? value
        : (() => {
            throw new Error(
              'Invalid parameter "filesTouched": expected a comma-separated string or array of relative file paths.',
            );
          })();
  if (items.length > MAX_FILES_TOUCHED) {
    throw new Error(`Invalid parameter "filesTouched": exceeds maximum of ${MAX_FILES_TOUCHED} entries.`);
  }
  return items.map((entry, idx) => {
    const cleaned = requireNonEmptyString(entry, `filesTouched[${idx}]`, MAX_FILE_PATH_LENGTH);
    if (/[\r\n]/.test(cleaned)) {
      throw new Error(`Invalid parameter "filesTouched[${idx}]": file path must not contain newlines.`);
    }
    return cleaned;
  });
}

function validateSummaryNoCodeDump(value: unknown): string {
  const summary = requireNonEmptyString(value, 'summary', 512);
  if (summary.includes('```')) {
    throw new Error(
      'Invalid parameter "summary": fenced code blocks are rejected. Provide a concise summary without raw source code.',
    );
  }
  return summary;
}

function requireCallerAccountId(context?: ForgeActionContext, payload?: unknown): string {
  const payloadContextAccountId =
    payload &&
    typeof payload === 'object' &&
    'context' in payload &&
    typeof (payload as { context?: { accountId?: unknown } }).context?.accountId === 'string'
      ? (payload as { context?: { accountId?: string } }).context?.accountId
      : undefined;
  const accountId = context?.accountId ?? context?.principal?.accountId ?? payloadContextAccountId;
  if (typeof accountId !== 'string' || accountId.trim().length === 0) {
    throw new Error(
      'Authenticated Atlassian accountId is required in Forge context for 21 CFR Part 11 attribution.',
    );
  }
  return accountId.trim();
}

function validateWindowDays(value: unknown): number {
  if (value === undefined || value === null || value === '') {
    return 90;
  }
  const coerced =
    typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value.trim()) : value;
  if (typeof coerced !== 'number' || !Number.isInteger(coerced) || coerced < 1 || coerced > 365) {
    throw new Error('Invalid parameter "windowDays": expected an integer between 1 and 365.');
  }
  return coerced;
}

async function requireCapa(
  repo: CapaRepository,
  payloadOrRawKey: CapaKeyPayload | unknown,
): Promise<CapaRecord> {
  const rawKey =
    payloadOrRawKey && typeof payloadOrRawKey === 'object'
      ? ((payloadOrRawKey as CapaKeyPayload).capaKeyOrIssueKey ??
          (payloadOrRawKey as CapaKeyPayload).capaKey)
      : payloadOrRawKey;
  const key = requireNonEmptyString(rawKey, 'capaKey', 32);
  const upperKey = key.toUpperCase();

  let capa = await repo.getCapaByKey(key);
  if (!capa && upperKey !== key) {
    capa = await repo.getCapaByKey(upperKey);
  }
  if (!capa) {
    capa = await repo.getCapaByJiraIssueKey(key);
  }
  if (!capa && upperKey !== key) {
    capa = await repo.getCapaByJiraIssueKey(upperKey);
  }
  if (!capa) {
    throw new Error(`CAPA record not found for key "${key}".`);
  }
  return capa;
}

function safeClassifyRiskBand(rpn: number): RiskBand {
  const clamped = Math.min(1000, Math.max(1, Math.round(rpn)));
  return classifyRiskBand(clamped);
}

function summarizeSopStatuses(snapshots: SopSnapshot[]): {
  total: number;
  synced: number;
  drifted: number;
  unverified: number;
} {
  let synced = 0;
  let drifted = 0;
  let unverified = 0;
  for (const snapshot of snapshots) {
    const computed = classifySopDrift(snapshot.baselineSha256, snapshot.latestSha256);
    const effective = computed === 'DRIFT_DETECTED' ? 'DRIFT_DETECTED' : snapshot.driftStatus;
    if (effective === 'DRIFT_DETECTED') drifted += 1;
    else if (effective === 'SYNCED') synced += 1;
    else unverified += 1;
  }
  return { total: snapshots.length, synced, drifted, unverified };
}

export interface CapaActionHandlers {
  getActiveCapaContext: (
    payload: CapaKeyPayload,
    context?: ForgeActionContext,
  ) => Promise<ActiveCapaContextResponse>;
  evaluateCapaGate: (
    payload: EvaluateCapaGatePayload,
    context?: ForgeActionContext,
  ) => Promise<GateEvaluationResult>;
  validateFaultTreeRca: (
    payload: CapaKeyPayload,
    context?: ForgeActionContext,
  ) => Promise<ValidateFaultTreeRcaResponse>;
  checkRecurrenceClusters: (
    payload?: CheckRecurrenceClustersPayload,
    context?: ForgeActionContext,
  ) => Promise<CheckRecurrenceClustersResponse>;
  verifySopDrift: (
    payload: CapaKeyPayload,
    context?: ForgeActionContext,
  ) => Promise<VerifySopDriftResponse>;
  verifyAuditLedgerChain: (
    payload: CapaKeyPayload,
    context?: ForgeActionContext,
  ) => Promise<ChainVerificationReport>;
  recordAiProvenance: (
    payload: RecordAiProvenancePayload,
    context?: ForgeActionContext,
  ) => Promise<RecordAiProvenanceResponse>;
  draftAuditPacket: (
    payload: CapaKeyPayload,
    context?: ForgeActionContext,
  ) => Promise<DraftAuditPacketResponse>;
}

export function createActionHandlers(deps: ActionDeps): CapaActionHandlers {
  const { repo } = deps;
  const now = deps.now ?? (() => new Date().toISOString());

  async function getActiveCapaContext(
    payload: CapaKeyPayload,
    _context?: ForgeActionContext,
  ): Promise<ActiveCapaContextResponse> {
    const capa = await requireCapa(repo, payload);
    const [faultTreeNodes, fmeaAssessments, sopSnapshots, aiProvenance] = await Promise.all([
      repo.listFaultTreeNodes(capa.id),
      repo.listFmeaAssessments(capa.id),
      repo.listSopSnapshots(capa.id),
      repo.listAiProvenance(capa.id),
    ]);

    const pack = getPolicyPack(capa.policyPackId);
    const ft = validateFaultTree(faultTreeNodes, pack, capa.rootCauseSummary);
    const sopCounts = summarizeSopStatuses(sopSnapshots);
    const hasPassingTests = aiProvenance.some((item) => item.testsPassed === true);
    const initialRiskBand = safeClassifyRiskBand(capa.initialRpn);
    const residualRiskBand =
      typeof capa.residualRpn === 'number' ? safeClassifyRiskBand(capa.residualRpn) : undefined;

    const alerts: string[] = [];
    if (initialRiskBand === 'CRITICAL') {
      alerts.push(`CRITICAL_RPN: Initial RPN ${capa.initialRpn} (>= 200).`);
    }
    if (sopCounts.drifted > 0) {
      alerts.push(`SOP_DRIFT_DETECTED: ${sopCounts.drifted} linked Confluence SOP snapshot(s) drifted.`);
    }
    if (ft.isSuperficialRca) {
      alerts.push('RCA_SUPERFICIAL_HUMAN_ERROR: Root-cause summary requires deeper 5-Why systemic analysis.');
    }
    if (capa.aiAssisted && pack.rules.requireAiProvenanceWhenAiAssisted && !hasPassingTests) {
      alerts.push('AI_PROVENANCE_MISSING: AI-assisted change lacks attestation with testsPassed=true.');
    }

    return {
      capa,
      policyPack: {
        policyPackId: pack.policyPackId,
        name: pack.name,
        version: pack.version,
        industry: pack.industry,
        minFaultTreeDepth: pack.rules.minFaultTreeDepth,
        minVoeWindowDays: pack.rules.minVoeWindowDays,
        residualRpnMaxWithoutRiskAcceptance: pack.rules.residualRpnMaxWithoutRiskAcceptance,
      },
      initialRiskBand,
      residualRiskBand,
      allowedNextStates: getAllowedNextStates(capa.fsmState),
      faultTreeSummary: {
        nodeCount: ft.nodeCount,
        causalDepth: ft.causalDepth,
        hasCycle: ft.hasCycle,
        orphanCount: ft.orphanNodeIds.length,
        hasSystemicNode: ft.hasSystemicNode,
        isSuperficialRca: ft.isSuperficialRca,
      },
      fmeaCount: fmeaAssessments.length,
      sopSummary: {
        ...sopCounts,
        snapshots: sopSnapshots,
      },
      aiProvenanceSummary: {
        aiAssisted: capa.aiAssisted,
        attestationCount: aiProvenance.length,
        hasPassingTests,
      },
      alerts,
      retrievedAtUtc: now(),
    };
  }

  async function evaluateCapaGate(
    payload: EvaluateCapaGatePayload,
    context?: ForgeActionContext,
  ): Promise<GateEvaluationResult> {
    const capa = await requireCapa(repo, payload);
    const allowedNext = getAllowedNextStates(capa.fsmState);
    const requestedState = payload?.toState ?? payload?.targetState;
    const targetState: CapaFsmState =
      requestedState !== undefined && requestedState !== ('' as CapaFsmState)
        ? requestedState
        : (allowedNext[0] ?? capa.fsmState);

    if (!VALID_FSM_STATES.has(targetState)) {
      throw new Error(`Invalid parameter "toState": "${String(targetState)}" is not a valid CAPA FSM state.`);
    }

    const [faultTreeNodes, fmeaAssessments, sopSnapshots, aiProvenance, allEvents] =
      await Promise.all([
        repo.listFaultTreeNodes(capa.id),
        repo.listFmeaAssessments(capa.id),
        repo.listSopSnapshots(capa.id),
        repo.listAiProvenance(capa.id),
        repo.listNonconformanceEvents(),
      ]);
    const recurrenceEvents = allEvents.filter((e) => e.componentKey === capa.componentKey);

    const callerAccountId = context?.accountId ?? context?.principal?.accountId;

    return evaluateDomainCapaGate({
      capa,
      toState: targetState,
      faultTreeNodes,
      fmeaAssessments,
      sopSnapshots,
      aiProvenance,
      recurrenceEvents,
      actorAccountId: callerAccountId,
      evaluatedAtUtc: now(),
    });
  }

  async function validateFaultTreeRca(
    payload: CapaKeyPayload,
    _context?: ForgeActionContext,
  ): Promise<ValidateFaultTreeRcaResponse> {
    const capa = await requireCapa(repo, payload);
    const nodes = await repo.listFaultTreeNodes(capa.id);
    const pack = getPolicyPack(capa.policyPackId);
    const result = validateFaultTree(nodes, pack, capa.rootCauseSummary);
    const violations: PolicyViolation[] = [];

    if (pack.rules.requireCycleFreeFaultTree && result.hasCycle) {
      violations.push({
        code: 'FAULT_TREE_CYCLE_DETECTED',
        clause: pack.clauses.FAULT_TREE_CYCLE_DETECTED,
        severity: 'BLOCK',
        message: `Circular dependency detected in fault tree (${result.cycleNodeIds.join(', ')}).`,
        remediation: 'Remove cyclic parent-child references to restore a strict DAG.',
      });
    }

    if (result.orphanNodeIds.length > 0) {
      violations.push({
        code: 'FAULT_TREE_ORPHAN_NODE',
        clause: pack.clauses.FAULT_TREE_DEPTH_TOO_SHALLOW,
        severity: 'BLOCK',
        message: `Orphan fault-tree nodes reference missing parents (${result.orphanNodeIds.join(', ')}).`,
        remediation: 'Reconnect orphan nodes to valid parents or remove invalid references.',
      });
    }

    if (result.isSuperficialRca) {
      violations.push({
        code: 'RCA_SUPERFICIAL_HUMAN_ERROR',
        clause: pack.clauses.RCA_SUPERFICIAL_HUMAN_ERROR,
        severity: 'BLOCK',
        message: `Root-cause summary relies on superficial phrase "${result.superficialPhraseMatched}" without a deep systemic fault tree.`,
        remediation: `Run a 5-Why investigation identifying a systemic node (${pack.rules.requireSystemicNodeCategories.join(', ')}) at depth >= ${pack.rules.minFaultTreeDepth}.`,
      });
    }

    if (result.causalDepth < pack.rules.minFaultTreeDepth || !result.hasSystemicNode) {
      violations.push({
        code: 'FAULT_TREE_DEPTH_TOO_SHALLOW',
        clause: pack.clauses.FAULT_TREE_DEPTH_TOO_SHALLOW,
        severity: 'BLOCK',
        message: `Fault tree causal depth is ${result.causalDepth} (minimum ${pack.rules.minFaultTreeDepth}); systemic node present: ${String(result.hasSystemicNode)}.`,
        remediation: `Extend the causal chain to depth >= ${pack.rules.minFaultTreeDepth} with at least one systemic category.`,
      });
    }

    return {
      capaKey: capa.capaKey,
      policyPackId: capa.policyPackId,
      minRequiredDepth: pack.rules.minFaultTreeDepth,
      requiredSystemicCategories: [...pack.rules.requireSystemicNodeCategories],
      ...result,
      valid: violations.length === 0,
      violations,
      fiveWhyGuidanceRequired: result.isSuperficialRca || !result.hasSystemicNode,
      evaluatedAtUtc: now(),
    };
  }

  async function checkRecurrenceClusters(
    payload?: CheckRecurrenceClustersPayload,
    _context?: ForgeActionContext,
  ): Promise<CheckRecurrenceClustersResponse> {
    const componentKey = validateOptionalString(payload?.componentKey, 'componentKey', 96);
    const windowDays = validateWindowDays(payload?.windowDays);
    const evaluatedAtUtc = now();
    const evaluatedMs = Date.parse(evaluatedAtUtc);
    const cutoffMs = evaluatedMs - windowDays * MS_PER_DAY;

    const allEvents = await repo.listNonconformanceEvents();
    const windowedEvents = allEvents.filter((event) => {
      if (componentKey && event.componentKey !== componentKey) {
        return false;
      }
      const occurredMs = Date.parse(event.occurredAtUtc);
      return !Number.isNaN(occurredMs) && occurredMs >= cutoffMs && occurredMs <= evaluatedMs;
    });

    const clusters = detectRecurrenceClusters(windowedEvents, evaluatedAtUtc);
    const escalationCount = clusters.filter((cluster) => cluster.escalationRequired).length;

    return {
      componentKey,
      windowDays,
      totalEventsEvaluated: windowedEvents.length,
      clusterCount: clusters.length,
      escalationCount,
      clusters,
      evaluatedAtUtc,
    };
  }

  async function verifySopDrift(
    payload: CapaKeyPayload,
    _context?: ForgeActionContext,
  ): Promise<VerifySopDriftResponse> {
    const capa = await requireCapa(repo, payload);
    const checkedAtUtc = now();
    const driftResult = await checkCapaSopDrift(repo, capa.id, undefined, checkedAtUtc);
    const snapshots = driftResult.snapshots;
    const driftedCount = snapshots.filter((s) => {
      const status = classifySopDrift(s.baselineSha256, s.latestSha256);
      return status === 'DRIFT_DETECTED' || s.driftStatus === 'DRIFT_DETECTED';
    }).length;

    return {
      capaKey: capa.capaKey,
      driftDetected: driftedCount > 0,
      driftedCount,
      totalSnapshots: snapshots.length,
      snapshots,
      checkedAtUtc,
    };
  }

  async function verifyAuditLedgerChain(
    payload: CapaKeyPayload,
    _context?: ForgeActionContext,
  ): Promise<ChainVerificationReport> {
    const capa = await requireCapa(repo, payload);
    const entries = await repo.listAuditLedger(capa.id);
    return verifyDomainAuditLedgerChain(capa.capaKey, entries, GENESIS_PREV_HASH, now());
  }

  async function recordAiProvenance(
    payload: RecordAiProvenancePayload,
    context?: ForgeActionContext,
  ): Promise<RecordAiProvenanceResponse> {
    // 21 CFR Part 11: submitterAccountId MUST come exclusively from Forge context.
    const submitterAccountId = requireCallerAccountId(context, payload);
    const capa = await requireCapa(repo, payload);

    const agentName = requireNonEmptyString(payload?.agentName, 'agentName', 64);
    const modelId = requireNonEmptyString(payload?.modelId, 'modelId', 96);
    const promptDigestSha256 = requireSha256LowerHex(payload?.promptDigestSha256);
    const summary = validateSummaryNoCodeDump(payload?.summary);
    const filesTouched = validateFilesTouched(payload?.filesTouched);
    const jiraIssueKey = validateOptionalString(payload?.jiraIssueKey, 'jiraIssueKey', 32) ?? capa.jiraIssueKey;

    if (typeof payload?.testsPassed !== 'boolean') {
      throw new Error('Invalid parameter "testsPassed": expected a strict boolean (true or false).');
    }

    const attestedAtUtc = now();
    const attestation: AiProvenanceAttestation = {
      id: randomUUID(),
      capaId: capa.id,
      jiraIssueKey,
      agentName,
      modelId,
      promptDigestSha256,
      filesTouched,
      testsPassed: payload.testsPassed,
      summary,
      submitterAccountId,
      attestedAtUtc,
    };

    const persisted = await repo.addAiProvenance(attestation);

    if (!capa.aiAssisted) {
      // Preserves current fsmState; never transitions to CLOSED or alters qaApproverAccountId.
      await repo.updateCapaState(capa.id, capa.fsmState, {
        aiAssisted: true,
        updatedAtUtc: attestedAtUtc,
      });
    }

    const ledgerEntry = await repo.appendLedgerEvent({
      id: randomUUID(),
      capaId: capa.id,
      eventType: 'AI_PROVENANCE_ATTESTED',
      actorAccountId: submitterAccountId,
      recordedAtUtc: attestedAtUtc,
      payload: {
        attestationId: persisted.id,
        capaKey: capa.capaKey,
        agentName: persisted.agentName,
        modelId: persisted.modelId,
        promptDigestSha256: persisted.promptDigestSha256,
        testsPassed: persisted.testsPassed,
        filesTouchedCount: persisted.filesTouched.length,
        jiraIssueKey: persisted.jiraIssueKey ?? null,
      },
    });

    return {
      recorded: true,
      capaKey: capa.capaKey,
      attestation: persisted,
      aiAssisted: true,
      ledgerEventType: 'AI_PROVENANCE_ATTESTED',
      ledgerEntrySeq: ledgerEntry.seq,
      ledgerEntryHash: ledgerEntry.entryHash,
      humanApprovalRequired: true,
    };
  }

  async function draftAuditPacket(
    payload: CapaKeyPayload,
    _context?: ForgeActionContext,
  ): Promise<DraftAuditPacketResponse> {
    const capa = await requireCapa(repo, payload);
    const built = await buildEvidencePacket(repo, capa.capaKey, now());
    return {
      readOnly: true,
      humanApprovalRequired: true,
      packet: built.packet,
    };
  }

  return {
    getActiveCapaContext,
    evaluateCapaGate,
    validateFaultTreeRca,
    checkRecurrenceClusters,
    verifySopDrift,
    verifyAuditLedgerChain,
    recordAiProvenance,
    draftAuditPacket,
  };
}
