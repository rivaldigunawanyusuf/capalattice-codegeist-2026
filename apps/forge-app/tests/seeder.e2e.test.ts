import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  GENESIS_PREV_HASH,
  verifyAuditLedgerChain,
  type AuditLedgerEntry,
} from '@capalattice/domain-rules';
import { runMigrationsWithExecutor } from '../src/db/migrations.js';
import { CapaRepository } from '../src/db/repositories.js';
import {
  resetRegulatedSandbox,
  seedRegulatedSandbox,
  type SandboxConfluenceClient,
  type SandboxJiraClient,
} from '../src/services/seeder.js';
import { createTiDbStrictMock, type TiDbStrictMock } from './helpers/tidbStrictMock.js';

interface SeedScenarioJson {
  scenarioId: string;
  capa?: { id: string; capaKey: string };
  auditLedger?: AuditLedgerEntry[];
}

interface SeedJson {
  seedVersion: string;
  genesisHash: string;
  scenarios: SeedScenarioJson[];
}

const SEED_PATH = resolve(import.meta.dirname, '../src/seed.json');
const seedJson = JSON.parse(readFileSync(SEED_PATH, 'utf8')) as SeedJson;

const FIXED_NOW = '2026-12-19T18:00:00Z';

describe('seeder E2E (TiDB strict mock)', () => {
  let mockSql: TiDbStrictMock;
  let repo: CapaRepository;

  beforeEach(async () => {
    mockSql = createTiDbStrictMock();
    await runMigrationsWithExecutor(mockSql);
    repo = new CapaRepository(mockSql);
  });

  it('enforces Forge SQL / TiDB strictness inside tidbStrictMock', async () => {
    const fkKeyword = 'FOREIGN' + ' ' + 'KEY';
    const aiKeyword = 'AUTO_' + 'INCREMENT';

    await expect(
      mockSql.execute(`CREATE TABLE bad_a (id VARCHAR(36) PRIMARY KEY, ref VARCHAR(36), ${fkKeyword} (ref) REFERENCES other(id))`),
    ).rejects.toThrow(/Forge SQL violation/);

    await expect(
      mockSql.execute(`CREATE TABLE bad_b (id INT ${aiKeyword} PRIMARY KEY)`),
    ).rejects.toThrow(/Forge SQL violation/);

    await expect(
      mockSql.execute('SELECT * FROM capa_records; SELECT * FROM fault_tree_nodes'),
    ).rejects.toThrow(/multiple statements/);

    expect(mockSql.getTableNames()).toHaveLength(10);
  });

  it('seeds idempotently twice with 11/11 exact SHA-256 ledger hashes matching seed.json', async () => {
    const first = await seedRegulatedSandbox(repo, {
      actorAccountId: 'acc-judge-01',
      nowIsoUtc: FIXED_NOW,
    });
    expect(first.seeded).toBe(true);
    expect(first.alreadySeeded).toBe(false);
    expect(first.scenarioCount).toBe(4);
    expect(first.capasSeeded).toBe(3);
    expect(first.faultTreeNodesSeeded).toBe(8);
    expect(first.fmeaAssessmentsSeeded).toBe(4);
    expect(first.sopSnapshotsSeeded).toBe(3);
    expect(first.aiProvenanceSeeded).toBe(1);
    expect(first.ledgerEntriesSeeded).toBe(11);
    expect(first.nonconformanceEventsSeeded).toBe(4);
    expect(first.evidenceLinksSeeded).toBe(11);
    expect(first.liveArtifactsCreated).toBe(0);
    expect(first.warnings).toEqual([]);

    // Second run must be strictly idempotent
    const second = await seedRegulatedSandbox(repo, {
      actorAccountId: 'acc-judge-01',
      nowIsoUtc: '2026-12-19T18:05:00Z',
    });
    expect(second.seeded).toBe(false);
    expect(second.alreadySeeded).toBe(true);
    expect(second.ledgerEntriesSeeded).toBe(11);

    expect(mockSql.getTableRows('capa_records')).toHaveLength(3);
    expect(mockSql.getTableRows('fault_tree_nodes')).toHaveLength(8);
    expect(mockSql.getTableRows('fmea_assessments')).toHaveLength(4);
    expect(mockSql.getTableRows('sop_snapshots')).toHaveLength(3);
    expect(mockSql.getTableRows('ai_provenance_attestations')).toHaveLength(1);
    expect(mockSql.getTableRows('audit_ledger_entries')).toHaveLength(11);
    expect(mockSql.getTableRows('nonconformance_events')).toHaveLength(4);
    expect(mockSql.getTableRows('evidence_links')).toHaveLength(11);
    expect(mockSql.getTableRows('sandbox_seed_runs')).toHaveLength(1);

    // Every evidence link must carry discoveryMode='sandbox-seed'
    for (const row of mockSql.getTableRows('evidence_links')) {
      expect(row.discovery_mode).toBe('sandbox-seed');
    }

    // Verify 11/11 exact SHA-256 hashes match seed.json verbatim
    let totalVerified = 0;
    for (const scenario of seedJson.scenarios) {
      if (!scenario.capa || !scenario.auditLedger) continue;
      const persistedLedger = await repo.listAuditLedger(scenario.capa.id);
      expect(persistedLedger).toHaveLength(scenario.auditLedger.length);

      for (let i = 0; i < scenario.auditLedger.length; i += 1) {
        expect(persistedLedger[i].entryHash).toBe(scenario.auditLedger[i].entryHash);
        expect(persistedLedger[i].prevEntryHash).toBe(scenario.auditLedger[i].prevEntryHash);
        expect(persistedLedger[i].seq).toBe(scenario.auditLedger[i].seq);
        totalVerified += 1;
      }

      const report = verifyAuditLedgerChain(
        scenario.capa.capaKey,
        persistedLedger,
        GENESIS_PREV_HASH,
        FIXED_NOW,
      );
      expect(report.chainValid).toBe(true);
      expect(report.entryCount).toBe(scenario.auditLedger.length);
      expect(report.headHash).toBe(
        scenario.auditLedger[scenario.auditLedger.length - 1].entryHash,
      );
    }
    expect(totalVerified).toBe(11);
  });

  it('computes NC-CLUSTER-09 SQL recurrence aggregation with count30d === 4 and escalationRequired === true', async () => {
    await seedRegulatedSandbox(repo, { nowIsoUtc: FIXED_NOW });

    const { sqlAggregates, clusters } = await repo.getRecurrenceAggregates(FIXED_NOW);
    expect(sqlAggregates).toHaveLength(1);
    expect(sqlAggregates[0]).toEqual({
      componentKey: 'ble-gatt-firmware',
      failureModeCode: 'FM-BLE-DROP',
      count30d: 4,
      count90d: 4,
      maxSeverity: 8,
    });

    expect(clusters).toHaveLength(1);
    expect(clusters[0].clusterKey).toBe('ble-gatt-firmware::FM-BLE-DROP');
    expect(clusters[0].count30d).toBe(4);
    expect(clusters[0].escalationRequired).toBe(true);
    expect(clusters[0].eventKeys).toEqual(['SUP-4501', 'SUP-4514', 'SUP-4532', 'SUP-4549']);
  });

  it('detects 1-byte tamper in the persisted audit ledger at the exact seq', async () => {
    await seedRegulatedSandbox(repo, { nowIsoUtc: FIXED_NOW });

    const tampered = mockSql.tamperRow(
      'audit_ledger_entries',
      (row) => row.capa_id === 'capa-uuid-102' && row.seq === 3,
      (row) => {
        const payload = JSON.parse(String(row.payload_json)) as Record<string, unknown>;
        payload.testsPassed = false;
        row.payload_json = JSON.stringify(payload);
      },
    );
    expect(tampered).toBe(true);

    const ledger = await repo.listAuditLedger('capa-uuid-102');
    const report = verifyAuditLedgerChain('CAPA-102', ledger, GENESIS_PREV_HASH, FIXED_NOW);
    expect(report.chainValid).toBe(false);
    expect(report.brokenAtSeq).toBe(3);
  });

  it('handles optional live Atlassian artifact creation with non-fatal warning capture', async () => {
    let jiraCounter = 1;
    const jiraClient: SandboxJiraClient = {
      listProjects: async () => [{ key: 'SANDBOX', name: 'Judge Sandbox' }],
      createIssue: async () => {
        if (jiraCounter === 2) {
          jiraCounter += 1;
          throw new Error('Jira API rate limit 429');
        }
        const key = `SANDBOX-${jiraCounter}`;
        jiraCounter += 1;
        return { id: String(jiraCounter), key };
      },
    };

    const confluenceClient: SandboxConfluenceClient = {
      listSpaces: async () => [{ id: 'space-1', key: 'QMS', name: 'Quality Docs' }],
      createPage: async (input) => ({ id: `page-${input.title.slice(0, 10)}`, version: 1 }),
    };

    const result = await seedRegulatedSandbox(repo, {
      actorAccountId: 'acc-judge-01',
      nowIsoUtc: FIXED_NOW,
      createLiveAtlassianArtifacts: true,
      jiraClient,
      confluenceClient,
    });

    expect(result.seeded).toBe(true);
    expect(result.capasSeeded).toBe(3);
    expect(result.ledgerEntriesSeeded).toBe(11);
    expect(result.liveArtifacts.jiraProjectKey).toBe('SANDBOX');
    expect(result.liveArtifacts.confluenceSpaceKey).toBe('QMS');
    expect(result.liveArtifacts.createdJiraIssues).toEqual(['SANDBOX-1', 'SANDBOX-3']);
    expect(result.liveArtifacts.createdConfluencePages).toHaveLength(3);
    expect(result.liveArtifactsCreated).toBe(5);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('429');
  });

  it('resets sandbox data cleanly without deleting non-sandbox records', async () => {
    await seedRegulatedSandbox(repo, { nowIsoUtc: FIXED_NOW });

    // Insert a non-sandbox CAPA and nonconformance event
    await repo.upsertCapa({
      id: 'capa-real-900',
      capaKey: 'CAPA-900',
      projectKey: 'PROD',
      title: 'Production CAPA',
      componentKey: 'auth-service',
      policyPackId: 'eu-dora-iso27001-soc2-change',
      safetyClass: 'DORA_CRITICAL',
      fsmState: 'INITIATED',
      voeMinWindowDays: 7,
      investigatorAccountId: 'acc-real-user',
      initialRpn: 120,
      aiAssisted: false,
      isSandboxSeed: false,
      createdAtUtc: FIXED_NOW,
      updatedAtUtc: FIXED_NOW,
    });
    await repo.upsertNonconformanceEvent({
      id: 'nc-real-900',
      eventKey: 'PROD-900',
      sourceSystem: 'JSM',
      componentKey: 'auth-service',
      failureModeCode: 'FM-AUTH-01',
      severity: 5,
      summary: 'Real event',
      occurredAtUtc: FIXED_NOW,
      isSandboxSeed: false,
    });

    const resetResult = await resetRegulatedSandbox(repo);
    expect(resetResult.reset).toBe(true);
    expect(resetResult.deletedCapas).toBe(3);
    expect(resetResult.deletedEvents).toBe(4);

    expect(await repo.hasSandboxSeed()).toBe(false);
    expect(mockSql.getTableRows('capa_records')).toHaveLength(1);
    expect(mockSql.getTableRows('capa_records')[0].capa_key).toBe('CAPA-900');
    expect(mockSql.getTableRows('nonconformance_events')).toHaveLength(1);
    expect(mockSql.getTableRows('nonconformance_events')[0].event_key).toBe('PROD-900');
    expect(mockSql.getTableRows('audit_ledger_entries')).toHaveLength(0);
    expect(mockSql.getTableRows('fault_tree_nodes')).toHaveLength(0);
    expect(mockSql.getTableRows('sop_snapshots')).toHaveLength(0);
    expect(mockSql.getTableRows('evidence_links')).toHaveLength(0);
  });

  it('falls back across multi-space Confluence candidates when first space returns HTTP 404', async () => {
    const calls: string[] = [];
    const confluenceClient: SandboxConfluenceClient = {
      listSpaces: async () => [
        { id: 'sp-restricted', key: 'LOCKED', name: 'Restricted Space' },
        { id: 'sp-writable', key: 'ENG', name: 'Engineering QMS' },
      ],
      createPage: async (input) => {
        calls.push(`${input.spaceKey}:${input.title}`);
        if (input.spaceKey === 'LOCKED') {
          const err = new Error('HTTP 404 NOT_FOUND');
          (err as { status?: number }).status = 404;
          throw err;
        }
        return { id: `pg-${calls.length}`, title: input.title, version: 1 };
      },
    };

    const result = await seedRegulatedSandbox(repo, {
      actorAccountId: 'acc-judge-01',
      nowIsoUtc: FIXED_NOW,
      createLiveAtlassianArtifacts: true,
      jiraClient: {
        listProjects: async () => [{ key: 'PLAT', name: 'Platform' }],
        createIssue: async (input) => ({ id: input.summary, key: 'PLAT-1' }),
      },
      confluenceClient,
    });

    expect(result.warnings).toEqual([]);
    expect(result.liveArtifacts.confluenceSpaceKey).toBe('ENG');
    expect(result.liveArtifacts.createdConfluencePages).toHaveLength(3);
    // Only the very first SOP attempts LOCKED; the next two stick directly to ENG.
    expect(calls.filter((c) => c.startsWith('LOCKED:'))).toHaveLength(1);
    expect(calls.filter((c) => c.startsWith('ENG:'))).toHaveLength(3);
  });
});
