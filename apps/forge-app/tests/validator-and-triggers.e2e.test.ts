import { beforeEach, describe, expect, it } from 'vitest';
import {
  GENESIS_PREV_HASH,
  verifyAuditLedgerChain,
} from '@capalattice/domain-rules';
import { runMigrationsWithExecutor } from '../src/db/migrations.js';
import { CapaRepository } from '../src/db/repositories.js';
import { seedRegulatedSandbox } from '../src/services/seeder.js';
import { createConfluenceSopTrigger } from '../src/triggers/confluenceSopTrigger.js';
import { createJiraIssueTrigger } from '../src/triggers/jiraIssueTrigger.js';
import { createWorkflowValidator } from '../src/validators/capaWorkflowValidator.js';
import { createTiDbStrictMock, type TiDbStrictMock } from './helpers/tidbStrictMock.js';

const FIXED_NOW = '2026-12-18T11:15:00Z';

describe('workflow validator & Forge triggers E2E (TiDB strict mock)', () => {
  let mockSql: TiDbStrictMock;
  let repo: CapaRepository;

  beforeEach(async () => {
    mockSql = createTiDbStrictMock();
    await runMigrationsWithExecutor(mockSql);
    repo = new CapaRepository(mockSql);
    await seedRegulatedSandbox(repo, { nowIsoUtc: FIXED_NOW });
  });

  it('blocks CAPA-101 (MED-101) with all 4 exact violations and appends a hash-chained GATE_BLOCKED entry', async () => {
    const validator = createWorkflowValidator(repo, () => '2026-12-18T11:20:00Z');
    const result = await validator({
      issue: { key: 'MED-101' },
      user: { accountId: 'acc-qa-investigator-01' },
      transition: { from: { name: 'Root Cause Analysis' }, to: { name: 'Closed' } },
    });

    expect(result.result).toBe(false);
    expect(result.errorMessage).toContain('RCA_SUPERFICIAL_HUMAN_ERROR');
    expect(result.errorMessage).toContain('FAULT_TREE_DEPTH_TOO_SHALLOW');
    expect(result.errorMessage).toContain('SOP_DRIFT_DETECTED');
    expect(result.errorMessage).toContain('SOD_VIOLATION_PART11');

    // Policy evaluation row persisted
    const evalRows = mockSql.getTableRows('policy_evaluations');
    expect(evalRows).toHaveLength(1);
    expect(evalRows[0].allowed).toBe(0);

    // Ledger now has 5 entries and hash chain remains 100% valid
    const ledger = await repo.listAuditLedger('capa-uuid-101');
    expect(ledger).toHaveLength(5);
    expect(ledger[4].eventType).toBe('GATE_BLOCKED');
    expect(ledger[4].seq).toBe(5);
    expect(
      verifyAuditLedgerChain('CAPA-101', ledger, GENESIS_PREV_HASH, '2026-12-18T11:20:00Z')
        .chainValid,
    ).toBe(true);
  });

  it('allows CAPA-102 (MED-219) when independent QA approves after VoE window', async () => {
    const validator = createWorkflowValidator(repo, () => '2026-12-17T13:05:00Z');
    const result = await validator({
      issue: { key: 'MED-219' },
      user: { accountId: 'acc-qa-director-independent-99' },
      transition: { from: { name: 'Effectiveness Verification' }, to: { name: 'Closed' } },
    });

    expect(result.result).toBe(true);
    expect(result.errorMessage).toBeUndefined();

    // Ledger remains at original 5 entries (no GATE_BLOCKED appended)
    const ledger = await repo.listAuditLedger('capa-uuid-102');
    expect(ledger).toHaveLength(5);
  });

  it('blocks CAPA-102 when closing actor matches investigator (21 CFR Part 11 SoD)', async () => {
    const validator = createWorkflowValidator(repo, () => '2026-12-17T13:05:00Z');
    const result = await validator({
      issue: { key: 'MED-219' },
      user: { accountId: 'acc-eng-investigator-02' },
      transition: { to: { name: 'Closed' } },
    });

    expect(result.result).toBe(false);
    expect(result.errorMessage).toContain('SOD_VIOLATION_PART11');
  });

  it('blocks CAPA-204 (PAY-204) strictly for AI_PROVENANCE_MISSING', async () => {
    const validator = createWorkflowValidator(repo, () => '2026-12-18T17:45:00Z');
    const result = await validator({
      issue: { key: 'PAY-204' },
      user: { accountId: 'acc-risk-officer-04' },
      transition: { from: { name: 'Implementation' }, to: { name: 'Effectiveness Verification' } },
    });

    expect(result.result).toBe(false);
    expect(result.errorMessage).toContain('AI_PROVENANCE_MISSING');
    expect(result.errorMessage).not.toContain('SOP_DRIFT_DETECTED');
    expect(result.errorMessage).not.toContain('SOD_VIOLATION_PART11');
  });

  it('passes through unlinked Jira issues without blocking workflow transitions', async () => {
    const validator = createWorkflowValidator(repo, () => FIXED_NOW);
    const result = await validator({
      issue: { key: 'UNRELATED-42' },
      user: { accountId: 'acc-any' },
      transition: { to: { name: 'Closed' } },
    });
    expect(result).toEqual({ result: true });
  });

  it('detects Confluence SOP SHA-256 drift and appends a valid hash-chained SOP_DRIFT_FLAGGED ledger entry', async () => {
    const trigger = createConfluenceSopTrigger(
      repo,
      async (pageId) => ({
        id: pageId,
        title: 'Battery Telemetry Calibration & Fault Verification',
        version: 5,
        storageBody: '<p>Updated procedure text bypassing 3.55V fallback threshold.</p>',
      }),
      () => '2026-12-19T09:00:00Z',
    );

    const outcome = await trigger({
      content: { id: 'conf-sop-bat-02' },
      atlassianId: 'acc-doc-editor-77',
    });

    expect(outcome.handled).toBe(true);
    expect(outcome.pageId).toBe('conf-sop-bat-02');
    expect(outcome.summary?.updatedSnapshots).toHaveLength(1);
    expect(outcome.summary?.updatedSnapshots[0].driftStatus).toBe('DRIFT_DETECTED');
    expect(outcome.summary?.updatedSnapshots[0].latestVersion).toBe(5);
    expect(outcome.summary?.flaggedLedgerEntries).toHaveLength(1);
    expect(outcome.summary?.flaggedLedgerEntries[0].eventType).toBe('SOP_DRIFT_FLAGGED');
    expect(outcome.summary?.flaggedLedgerEntries[0].actorAccountId).toBe('acc-doc-editor-77');

    // Hash chain on CAPA-102 remains strictly valid after appending entry #6
    const ledger = await repo.listAuditLedger('capa-uuid-102');
    expect(ledger).toHaveLength(6);
    expect(ledger[5].eventType).toBe('SOP_DRIFT_FLAGGED');
    const report = verifyAuditLedgerChain(
      'CAPA-102',
      ledger,
      GENESIS_PREV_HASH,
      '2026-12-19T09:00:00Z',
    );
    expect(report.chainValid).toBe(true);

    // Subsequent workflow validator call on MED-219 must now block due to SOP_DRIFT_DETECTED
    const validator = createWorkflowValidator(repo, () => '2026-12-19T09:05:00Z');
    const gate = await validator({
      issue: { key: 'MED-219' },
      user: { accountId: 'acc-qa-director-independent-99' },
      transition: { to: { name: 'Closed' } },
    });
    expect(gate.result).toBe(false);
    expect(gate.errorMessage).toContain('SOP_DRIFT_DETECTED');
  });

  it('uses inline Confluence event storage body directly when provided', async () => {
    let fetcherCalled = false;
    const trigger = createConfluenceSopTrigger(
      repo,
      async () => {
        fetcherCalled = true;
        throw new Error('Should not be called');
      },
      () => '2026-12-19T10:00:00Z',
    );

    const outcome = await trigger({
      content: {
        id: 'conf-sop-pay-09',
        version: { number: 4 },
        body: { storage: { value: '<div>Modified settlement retry SLA policy text.</div>' } },
      },
      atlassianId: 'acc-risk-editor-02',
    });

    expect(fetcherCalled).toBe(false);
    expect(outcome.handled).toBe(true);
    expect(outcome.summary?.updatedSnapshots[0].driftStatus).toBe('DRIFT_DETECTED');
    expect(outcome.summary?.flaggedLedgerEntries).toHaveLength(1);
  });

  it('updates CAPA timestamp and appends STATE_TRANSITION via jiraIssueTrigger on status change', async () => {
    const trigger = createJiraIssueTrigger(repo, () => '2026-12-19T11:00:00Z');
    const outcome = await trigger({
      issue: { key: 'PAY-204', fields: { status: { name: 'EFFECTIVENESS_VERIFICATION' } } },
      atlassianId: 'acc-fintech-dev-02',
      changelog: {
        items: [
          {
            field: 'status',
            fromString: 'IMPLEMENTATION',
            toString: 'EFFECTIVENESS_VERIFICATION',
          },
        ],
      },
    });

    expect(outcome).toEqual({
      handled: true,
      capaKey: 'CAPA-204',
      ledgerAppended: true,
    });

    const updated = await repo.getCapaByKey('CAPA-204');
    expect(updated?.fsmState).toBe('EFFECTIVENESS_VERIFICATION');
    expect(updated?.updatedAtUtc).toBe('2026-12-19T11:00:00Z');

    const ledger = await repo.listAuditLedger('capa-uuid-204');
    expect(ledger).toHaveLength(3);
    expect(ledger[2].eventType).toBe('STATE_TRANSITION');
    expect(verifyAuditLedgerChain('CAPA-204', ledger, GENESIS_PREV_HASH).chainValid).toBe(true);
  });

  it('parses stringified JSON validator config and supports UI alias keys', async () => {
    const validator = createWorkflowValidator(repo, () => '2026-12-18T11:25:00Z');
    const result = await validator({
      issue: { key: 'MED-101' },
      user: { accountId: 'acc-qa-director-independent-99' },
      transition: { to: { name: 'Closed' } },
      configuration: JSON.stringify({
        blockHumanErrorRca: false,
        blockSopDrift: false,
        minFaultTreeDepth: 3,
      }),
    });

    expect(result.result).toBe(false);
    expect(result.errorMessage).toContain('FAULT_TREE_DEPTH_TOO_SHALLOW');
    expect(result.errorMessage).not.toContain('RCA_SUPERFICIAL_HUMAN_ERROR');
    expect(result.errorMessage).not.toContain('SOP_DRIFT_DETECTED');
  });
});
