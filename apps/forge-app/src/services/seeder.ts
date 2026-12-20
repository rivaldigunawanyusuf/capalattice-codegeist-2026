/**
 * Idempotent judge & demo sandbox seeder for CapaLattice.
 * Loads all 4 pre-verified scenarios verbatim from ../seed.json and persists
 * them into Forge SQL (Managed TiDB) via CapaRepository.
 *
 * Ledger entries are inserted via insertLedgerEntryRaw so all 11 pre-verified
 * SHA-256 hashes in seed.json match 1:1. Optional live Jira/Confluence sample
 * artifact creation is non-fatal and never aborts sandbox SQL seeding.
 */

import { randomUUID } from 'node:crypto';
import type {
  AiProvenanceAttestation,
  AuditLedgerEntry,
  CapaRecord,
  FaultTreeNode,
  FmeaAssessment,
  NonconformanceEvent,
  SopSnapshot,
} from '@capalattice/domain-rules';
import seedFixture from '../seed.json';
import type { CapaRepository, EvidenceLinkRecord } from '../db/repositories';

interface RawFaultTreeNode extends Omit<FaultTreeNode, 'parentNodeId'> {
  parentNodeId?: string | null;
}

interface RawCapaScenario {
  scenarioId: string;
  expectedVerdict: string;
  expectedViolations?: string[];
  capa: CapaRecord;
  faultTreeNodes: RawFaultTreeNode[];
  fmeaAssessments: FmeaAssessment[];
  sopSnapshots: SopSnapshot[];
  aiProvenance: AiProvenanceAttestation[];
  auditLedger: AuditLedgerEntry[];
}

interface RawClusterScenario {
  scenarioId: string;
  expectedVerdict: string;
  clusterKey: string;
  events: NonconformanceEvent[];
}

type RawScenario = RawCapaScenario | RawClusterScenario;

interface SeedFixture {
  seedVersion: string;
  genesisHash: string;
  scenarios: RawScenario[];
}

export interface SandboxJiraClient {
  listProjects?: () => Promise<Array<{ key: string; name?: string }>>;
  createIssue?: (input: {
    projectKey: string;
    summary: string;
    description: string;
    issueType?: string;
  }) => Promise<{ id?: string; key: string }>;
}

export interface SandboxConfluenceClient {
  listSpaces?: () => Promise<Array<{ id?: string; key: string; name?: string }>>;
  createPage?: (input: {
    spaceKey?: string;
    spaceId?: string;
    title: string;
    bodyHtml: string;
  }) => Promise<{ id: string; title?: string; version?: number }>;
}

export interface SeedOptions {
  actorAccountId?: string;
  nowIsoUtc?: string;
  createLiveAtlassianArtifacts?: boolean;
  jiraClient?: SandboxJiraClient;
  confluenceClient?: SandboxConfluenceClient;
  projectKeyOverride?: string;
  spaceKeyOverride?: string;
}

export interface LiveArtifactSummary {
  jiraProjectKey?: string;
  confluenceSpaceKey?: string;
  createdJiraIssues: string[];
  createdConfluencePages: string[];
}

export interface SeedResult {
  seeded: boolean;
  alreadySeeded: boolean;
  seedVersion: string;
  scenarioCount: number;
  capasSeeded: number;
  faultTreeNodesSeeded: number;
  fmeaAssessmentsSeeded: number;
  sopSnapshotsSeeded: number;
  aiProvenanceSeeded: number;
  ledgerEntriesSeeded: number;
  nonconformanceEventsSeeded: number;
  evidenceLinksSeeded: number;
  liveArtifactsCreated: number;
  liveArtifacts: LiveArtifactSummary;
  warnings: string[];
  message: string;
}

export interface ResetResult {
  reset: boolean;
  deletedCapas: number;
  deletedEvents: number;
  message: string;
}

function isCapaScenario(scenario: RawScenario): scenario is RawCapaScenario {
  return 'capa' in scenario && Boolean(scenario.capa);
}

function isClusterScenario(scenario: RawScenario): scenario is RawClusterScenario {
  return 'events' in scenario && Array.isArray(scenario.events);
}

function buildEvidenceLinksForScenario(scenario: RawCapaScenario): EvidenceLinkRecord[] {
  const links: EvidenceLinkRecord[] = [];
  const { capa, sopSnapshots, faultTreeNodes, aiProvenance } = scenario;
  const suffix = capa.capaKey.replace(/[^0-9A-Za-z]/g, '').toLowerCase();
  let idx = 1;

  const pushLink = (
    sourceType: string,
    sourceKey: string,
    targetType: string,
    targetKey: string,
    relationLabel: string,
  ): void => {
    links.push({
      id: `evl-${suffix}-${idx}`,
      capaId: capa.id,
      sourceType,
      sourceKey,
      targetType,
      targetKey,
      relationLabel,
      discoveryMode: 'sandbox-seed',
      createdAtUtc: capa.createdAtUtc,
    });
    idx += 1;
  };

  if (capa.jiraIssueKey) {
    pushLink('CAPA', capa.capaKey, 'JIRA_ISSUE', capa.jiraIssueKey, 'TRACKED_BY');
  }

  for (const sop of sopSnapshots) {
    pushLink('CAPA', capa.capaKey, 'CONFLUENCE_SOP', sop.sopCode, 'GOVERNED_BY_SOP');
  }

  for (const node of faultTreeNodes) {
    if (node.linkedTaskKey) {
      pushLink('CAPA', capa.capaKey, 'JIRA_TASK', node.linkedTaskKey, 'MITIGATED_BY');
    }
  }

  for (const att of aiProvenance) {
    pushLink('CAPA', capa.capaKey, 'AI_PROVENANCE', att.id, 'ATTESTED_BY_AI');
  }

  return links;
}

async function createOptionalLiveArtifacts(
  fixture: SeedFixture,
  options: SeedOptions,
  warnings: string[],
): Promise<LiveArtifactSummary> {
  const summary: LiveArtifactSummary = {
    createdJiraIssues: [],
    createdConfluencePages: [],
  };

  const capaScenarios = fixture.scenarios.filter(isCapaScenario);

  if (options.jiraClient) {
    try {
      let projectKey = options.projectKeyOverride?.trim();
      if (!projectKey && typeof options.jiraClient.listProjects === 'function') {
        const projects = await options.jiraClient.listProjects();
        projectKey = projects[0]?.key?.trim();
      }
      if (!projectKey) {
        warnings.push('No active Jira project detected; skipped creating sample Jira issues.');
      } else if (typeof options.jiraClient.createIssue === 'function') {
        summary.jiraProjectKey = projectKey;
        for (const scenario of capaScenarios) {
          try {
            const created = await options.jiraClient.createIssue({
              projectKey,
              summary: `[CapaLattice Demo] ${scenario.capa.capaKey}: ${scenario.capa.title}`,
              description: scenario.capa.rootCauseSummary ?? scenario.capa.title,
              issueType: 'Task',
            });
            summary.createdJiraIssues.push(created.key);
          } catch (err) {
            warnings.push(
              `Failed to create live Jira issue for ${scenario.capa.capaKey}: ${
                err instanceof Error ? err.message : String(err)
              }`,
            );
          }
        }
      } else {
        warnings.push('Jira client does not expose createIssue; skipped live Jira issue creation.');
      }
    } catch (err) {
      warnings.push(
        `Failed to auto-detect Jira project for live sandbox artifacts: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  } else {
    warnings.push('No Jira client configured; skipped live Jira issue creation.');
  }

  if (options.confluenceClient) {
    try {
      const candidates: Array<{ id?: string; key: string }> = [];
      const overrideKey = options.spaceKeyOverride?.trim();
      if (overrideKey) {
        candidates.push({ key: overrideKey });
      } else if (typeof options.confluenceClient.listSpaces === 'function') {
        const spaces = await options.confluenceClient.listSpaces();
        for (const s of spaces.slice(0, 8)) {
          const key = s.key?.trim();
          const id = s.id?.trim();
          if (key || id) {
            candidates.push({ id, key: key || id || '' });
          }
        }
      }

      if (candidates.length === 0) {
        warnings.push('No active Confluence space detected; skipped creating sample SOP pages.');
      } else if (typeof options.confluenceClient.createPage === 'function') {
        let resolvedSpace: { id?: string; key: string } | null = null;
        for (const scenario of capaScenarios) {
          for (const sop of scenario.sopSnapshots) {
            const spacesToTry: Array<{ id?: string; key: string }> = resolvedSpace
              ? [resolvedSpace]
              : candidates;
            let lastErr: unknown;
            let createdPage: { id: string; title?: string; version?: number } | null = null;
            for (const candidate of spacesToTry) {
              try {
                createdPage = await options.confluenceClient.createPage({
                  spaceKey: candidate.key,
                  spaceId: candidate.id,
                  title: `${sop.sopCode}: ${sop.sopTitle}`,
                  bodyHtml: `<p><strong>${sop.sopCode}</strong> (${scenario.capa.capaKey}) baseline v${sop.baselineVersion}.</p><p>Status: ${sop.driftStatus}</p>`,
                });
                if (!resolvedSpace) {
                  resolvedSpace = candidate;
                  summary.confluenceSpaceKey = candidate.key;
                }
                break;
              } catch (err) {
                lastErr = err;
              }
            }
            if (createdPage) {
              summary.createdConfluencePages.push(createdPage.id);
            } else {
              warnings.push(
                `Failed to create live Confluence page for ${sop.sopCode}: ${
                  lastErr instanceof Error ? lastErr.message : String(lastErr)
                }`,
              );
            }
          }
        }
      }
    } catch (err) {
      warnings.push(
        `Failed to auto-detect Confluence space for live sandbox artifacts: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  } else {
    warnings.push('No Confluence client configured; skipped live SOP page creation.');
  }

  return summary;
}

export async function seedRegulatedSandbox(
  repo: CapaRepository,
  options: SeedOptions = {},
): Promise<SeedResult> {
  const fixture = seedFixture as SeedFixture;
  const actorAccountId = options.actorAccountId?.trim() || 'system:sandbox-seeder';
  const nowIsoUtc = options.nowIsoUtc ?? new Date().toISOString();
  const warnings: string[] = [];

  const alreadySeeded = await repo.hasSandboxSeed();

  let capasSeeded = 0;
  let faultTreeNodesSeeded = 0;
  let fmeaAssessmentsSeeded = 0;
  let sopSnapshotsSeeded = 0;
  let aiProvenanceSeeded = 0;
  let ledgerEntriesSeeded = 0;
  let nonconformanceEventsSeeded = 0;
  let evidenceLinksSeeded = 0;

  for (const scenario of fixture.scenarios) {
    if (isCapaScenario(scenario)) {
      await repo.upsertCapa({
        ...scenario.capa,
        isSandboxSeed: true,
      });
      capasSeeded += 1;

      const normalizedNodes: FaultTreeNode[] = scenario.faultTreeNodes.map((node) => ({
        ...node,
        parentNodeId: node.parentNodeId ?? undefined,
      }));
      await repo.replaceFaultTreeNodes(scenario.capa.id, normalizedNodes);
      faultTreeNodesSeeded += normalizedNodes.length;

      for (const fmea of scenario.fmeaAssessments) {
        await repo.addFmeaAssessment(fmea);
        fmeaAssessmentsSeeded += 1;
      }

      for (const sop of scenario.sopSnapshots) {
        await repo.upsertSopSnapshot(sop);
        sopSnapshotsSeeded += 1;
      }

      for (const att of scenario.aiProvenance) {
        await repo.addAiProvenance(att);
        aiProvenanceSeeded += 1;
      }

      for (const entry of scenario.auditLedger) {
        await repo.insertLedgerEntryRaw(entry);
        ledgerEntriesSeeded += 1;
      }

      const evidenceLinks = buildEvidenceLinksForScenario(scenario);
      for (const link of evidenceLinks) {
        await repo.upsertEvidenceLink(link);
        evidenceLinksSeeded += 1;
      }
    } else if (isClusterScenario(scenario)) {
      for (const event of scenario.events) {
        await repo.upsertNonconformanceEvent({
          ...event,
          isSandboxSeed: true,
        });
        nonconformanceEventsSeeded += 1;
      }
    }
  }

  if (!alreadySeeded) {
    await repo.recordSandboxSeedRun({
      id: randomUUID(),
      seedVersion: fixture.seedVersion,
      scenarioCount: fixture.scenarios.length,
      seededBy: actorAccountId,
      seededAtUtc: nowIsoUtc,
    });
  }

  const liveArtifacts: LiveArtifactSummary = options.createLiveAtlassianArtifacts
    ? await createOptionalLiveArtifacts(fixture, options, warnings)
    : { createdJiraIssues: [], createdConfluencePages: [] };

  const liveArtifactsCreated =
    liveArtifacts.createdJiraIssues.length + liveArtifacts.createdConfluencePages.length;

  const warningSuffix = warnings.length > 0 ? ` Warnings: ${warnings.join(' | ')}` : '';
  const liveSuffix =
    options.createLiveAtlassianArtifacts
      ? ` Live artifacts created: ${liveArtifacts.createdJiraIssues.length} Jira issue(s), ${liveArtifacts.createdConfluencePages.length} Confluence page(s).`
      : '';
  const message = alreadySeeded
    ? `Sandbox already seeded (v${fixture.seedVersion}); verified ${capasSeeded} CAPAs, ${nonconformanceEventsSeeded} events, and ${ledgerEntriesSeeded} ledger entries idempotently.${liveSuffix}${warningSuffix}`
    : `Seeded ${fixture.scenarios.length} scenarios (${capasSeeded} CAPAs, ${nonconformanceEventsSeeded} events, ${ledgerEntriesSeeded} hash-chained ledger entries).${liveSuffix}${warningSuffix}`;

  return {
    seeded: !alreadySeeded,
    alreadySeeded,
    seedVersion: fixture.seedVersion,
    scenarioCount: fixture.scenarios.length,
    capasSeeded,
    faultTreeNodesSeeded,
    fmeaAssessmentsSeeded,
    sopSnapshotsSeeded,
    aiProvenanceSeeded,
    ledgerEntriesSeeded,
    nonconformanceEventsSeeded,
    evidenceLinksSeeded,
    liveArtifactsCreated,
    liveArtifacts,
    warnings,
    message,
  };
}

export async function resetRegulatedSandbox(repo: CapaRepository): Promise<ResetResult> {
  const existingEvents = await repo.listNonconformanceEvents();
  const deletedEvents = existingEvents.filter((event) => event.isSandboxSeed).length;
  const deletedCapas = await repo.deleteSandboxData();

  return {
    reset: true,
    deletedCapas,
    deletedEvents,
    message: `Deleted ${deletedCapas} sandbox CAPA(s) and ${deletedEvents} sandbox nonconformance event(s).`,
  };
}
