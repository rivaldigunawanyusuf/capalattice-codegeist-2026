import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { beforeEach, describe, expect, it } from 'vitest';
import { verifyAuditLedgerChain, GENESIS_PREV_HASH } from '@capalattice/domain-rules';
import { createActionHandlers } from '../src/actions/index.js';
import { runMigrationsWithExecutor } from '../src/db/migrations.js';
import { CapaRepository } from '../src/db/repositories.js';
import { seedRegulatedSandbox } from '../src/services/seeder.js';
import { createTiDbStrictMock, type TiDbStrictMock } from './helpers/tidbStrictMock.js';

const FIXED_NOW = '2026-12-19T18:00:00Z';
const VALID_DIGEST = 'a'.repeat(64);

describe('Rovo / MCP 8-tool action handlers E2E (TiDB strict mock)', () => {
  let mockSql: TiDbStrictMock;
  let repo: CapaRepository;
  let handlers: ReturnType<typeof createActionHandlers>;

  beforeEach(async () => {
    mockSql = createTiDbStrictMock();
    await runMigrationsWithExecutor(mockSql);
    repo = new CapaRepository(mockSql);
    await seedRegulatedSandbox(repo, { nowIsoUtc: FIXED_NOW });
    handlers = createActionHandlers({ repo, now: () => FIXED_NOW });
  });

  it('1. get-active-capa-context returns deterministic context & alerts', async () => {
    const ctx101 = await handlers.getActiveCapaContext({ capaKey: 'CAPA-101' });
    expect(ctx101.capa.capaKey).toBe('CAPA-101');
    expect(ctx101.initialRiskBand).toBe('CRITICAL');
    expect(ctx101.sopSummary.drifted).toBe(1);
    expect(ctx101.faultTreeSummary.isSuperficialRca).toBe(true);
    expect(ctx101.alerts.some((a) => a.startsWith('CRITICAL_RPN'))).toBe(true);
    expect(ctx101.alerts.some((a) => a.startsWith('SOP_DRIFT_DETECTED'))).toBe(true);
    expect(ctx101.alerts.some((a) => a.startsWith('RCA_SUPERFICIAL_HUMAN_ERROR'))).toBe(true);

    // Confirm clean JSON round-trip
    expect(() => JSON.stringify(ctx101)).not.toThrow();
  });

  it('2. evaluate-capa-gate evaluates all 3 CAPA scenarios accurately', async () => {
    const g101 = await handlers.evaluateCapaGate({ capaKey: 'CAPA-101', targetState: 'CLOSED' });
    expect(g101.allowed).toBe(false);
    expect(g101.violations.map((v) => v.code)).toEqual([
      'RCA_SUPERFICIAL_HUMAN_ERROR',
      'FAULT_TREE_DEPTH_TOO_SHALLOW',
      'SOP_DRIFT_DETECTED',
      'SOD_VIOLATION_PART11',
    ]);

    const g102 = await handlers.evaluateCapaGate(
      { capaKey: 'CAPA-102', targetState: 'CLOSED' },
      { accountId: 'acc-qa-director-independent-99' },
    );
    expect(g102.allowed).toBe(true);
    expect(g102.violations).toEqual([]);

    const g204 = await handlers.evaluateCapaGate({
      capaKey: 'CAPA-204',
      targetState: 'EFFECTIVENESS_VERIFICATION',
    });
    expect(g204.allowed).toBe(false);
    expect(g204.violations.map((v) => v.code)).toEqual(['AI_PROVENANCE_MISSING']);
  });

  it('3. validate-fault-tree-rca catches superficial RCA on CAPA-101 and passes CAPA-102', async () => {
    const ft101 = await handlers.validateFaultTreeRca({ capaKey: 'CAPA-101' });
    expect(ft101.valid).toBe(false);
    expect(ft101.fiveWhyGuidanceRequired).toBe(true);
    expect(ft101.violations.map((v) => v.code)).toContain('RCA_SUPERFICIAL_HUMAN_ERROR');
    expect(ft101.violations.map((v) => v.code)).toContain('FAULT_TREE_DEPTH_TOO_SHALLOW');

    const ft102 = await handlers.validateFaultTreeRca({ capaKey: 'CAPA-102' });
    expect(ft102.valid).toBe(true);
    expect(ft102.fiveWhyGuidanceRequired).toBe(false);
    expect(ft102.causalDepth).toBe(2);
    expect(ft102.hasSystemicNode).toBe(true);
  });

  it('4. check-recurrence-clusters detects NC-CLUSTER-09 escalation (count30d === 4)', async () => {
    const result = await handlers.checkRecurrenceClusters({
      componentKey: 'ble-gatt-firmware',
      windowDays: 30,
    });
    expect(result.totalEventsEvaluated).toBe(4);
    expect(result.clusterCount).toBe(1);
    expect(result.escalationCount).toBe(1);
    expect(result.clusters[0].clusterKey).toBe('ble-gatt-firmware::FM-BLE-DROP');
    expect(result.clusters[0].count30d).toBe(4);
    expect(result.clusters[0].escalationRequired).toBe(true);
  });

  it('5. verify-sop-drift reports drift on CAPA-101 and synced on CAPA-102', async () => {
    const d101 = await handlers.verifySopDrift({ capaKey: 'CAPA-101' });
    expect(d101.capaKey).toBe('CAPA-101');
    expect(d101.driftDetected).toBe(true);
    expect(d101.driftedCount).toBe(1);

    const d102 = await handlers.verifySopDrift({ capaKey: 'CAPA-102' });
    expect(d102.capaKey).toBe('CAPA-102');
    expect(d102.driftDetected).toBe(false);
    expect(d102.driftedCount).toBe(0);
  });

  it('6. verify-audit-ledger-chain verifies CAPA-102 5-entry SHA-256 chain', async () => {
    const report = await handlers.verifyAuditLedgerChain({ capaKey: 'CAPA-102' });
    expect(report.capaKey).toBe('CAPA-102');
    expect(report.chainValid).toBe(true);
    expect(report.entryCount).toBe(5);
    expect(report.genesisHash).toBe(GENESIS_PREV_HASH);
  });

  it('7. record-ai-provenance binds trusted context.accountId, rejects bad digests, and unblocks CAPA-204', async () => {
    // Rejects missing authenticated context
    await expect(
      handlers.recordAiProvenance({
        capaKey: 'CAPA-204',
        agentName: 'Claude Code',
        modelId: 'claude-sonnet-4',
        promptDigestSha256: VALID_DIGEST,
        testsPassed: true,
        summary: 'Added idempotency guard.',
      }),
    ).rejects.toThrow(/accountId/);

    // Rejects malformed promptDigestSha256
    await expect(
      handlers.recordAiProvenance(
        {
          capaKey: 'CAPA-204',
          agentName: 'Claude Code',
          modelId: 'claude-sonnet-4',
          promptDigestSha256: 'NOT-A-VALID-SHA256',
          testsPassed: true,
          summary: 'Added idempotency guard.',
        },
        { accountId: 'acc-trusted-dev-55' },
      ),
    ).rejects.toThrow(/promptDigestSha256/);

    // Rejects uppercase hex digest
    await expect(
      handlers.recordAiProvenance(
        {
          capaKey: 'CAPA-204',
          agentName: 'Claude Code',
          modelId: 'claude-sonnet-4',
          promptDigestSha256: 'A'.repeat(64),
          testsPassed: true,
          summary: 'Added idempotency guard.',
        },
        { accountId: 'acc-trusted-dev-55' },
      ),
    ).rejects.toThrow(/promptDigestSha256/);

    // Rejects fenced code block in summary
    await expect(
      handlers.recordAiProvenance(
        {
          capaKey: 'CAPA-204',
          agentName: 'Claude Code',
          modelId: 'claude-sonnet-4',
          promptDigestSha256: VALID_DIGEST,
          testsPassed: true,
          summary: '```ts\nconst secret = 1;\n```',
        },
        { accountId: 'acc-trusted-dev-55' },
      ),
    ).rejects.toThrow(/fenced code blocks/);

    // Ignores spoofed submitterAccountId/accountId in payload and derives strictly from context
    const spoofedPayload = {
      capaKey: 'CAPA-204',
      agentName: 'Claude Code',
      modelId: 'claude-sonnet-4',
      promptDigestSha256: VALID_DIGEST,
      testsPassed: true,
      summary: 'Implemented persisted idempotency key constraint with replay unit tests.',
      filesTouched: ['src/retryWorker.ts', 'tests/retryWorker.test.ts'],
      submitterAccountId: 'acc-spoofed-admin',
      accountId: 'acc-spoofed-admin',
    };

    const recorded = await handlers.recordAiProvenance(spoofedPayload, {
      accountId: 'acc-trusted-dev-55',
    });

    expect(recorded.recorded).toBe(true);
    expect(recorded.attestation.submitterAccountId).toBe('acc-trusted-dev-55');
    expect(recorded.attestation.submitterAccountId).not.toBe('acc-spoofed-admin');
    expect(recorded.ledgerEventType).toBe('AI_PROVENANCE_ATTESTED');
    expect(recorded.ledgerEntrySeq).toBe(3);
    expect(recorded.humanApprovalRequired).toBe(true);

    // CAPA-204 must remain in IMPLEMENTATION (action never closes a CAPA)
    const capaAfter = await repo.getCapaByKey('CAPA-204');
    expect(capaAfter?.fsmState).toBe('IMPLEMENTATION');

    // Ledger chain remains valid after appending entry #3
    const ledgerAfter = await repo.listAuditLedger('capa-uuid-204');
    expect(verifyAuditLedgerChain('CAPA-204', ledgerAfter, GENESIS_PREV_HASH).chainValid).toBe(
      true,
    );

    // CAPA-204 gate evaluation now passes!
    const gateAfter = await handlers.evaluateCapaGate(
      { capaKey: 'CAPA-204', targetState: 'EFFECTIVENESS_VERIFICATION' },
      { accountId: 'acc-risk-officer-04' },
    );
    expect(gateAfter.allowed).toBe(true);
    expect(gateAfter.aiProvenanceVerified).toBe(true);
    expect(gateAfter.violations).toEqual([]);
  });

  it('8. draft-audit-packet returns complete read-only EvidencePacket JSON', async () => {
    const draft = await handlers.draftAuditPacket({ capaKey: 'CAPA-102' });
    expect(draft.readOnly).toBe(true);
    expect(draft.humanApprovalRequired).toBe(true);
    expect(draft.packet.schemaVersion).toBe('1.0.0');
    expect(draft.packet.capa.capaKey).toBe('CAPA-102');
    expect(draft.packet.integrity.chainValid).toBe(true);
    expect(draft.packet.auditLedger).toHaveLength(5);
    expect(() => JSON.stringify(draft)).not.toThrow();
  });

  it('9. accepts canonical manifest.yml input keys, Jira issue key fallback, comma-separated filesTouched, and string windowDays', async () => {
    const manifestPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../manifest.yml',
    );
    const manifest = yaml.load(fs.readFileSync(manifestPath, 'utf8')) as {
      modules?: {
        action?: Array<{ key: string; inputs?: Record<string, unknown> }>;
      };
    };
    const actionMap = new Map(
      (manifest.modules?.action ?? []).map((a) => [a.key, Object.keys(a.inputs ?? {})]),
    );

    expect(actionMap.get('get-active-capa-context')).toContain('capaKeyOrIssueKey');
    expect(actionMap.get('evaluate-capa-gate')).toContain('toState');
    expect(actionMap.get('record-ai-provenance')).toContain('filesTouched');

    // get-active-capa-context works with canonical manifest key (CAPA key and Jira issue key)
    const byCapaKey = await handlers.getActiveCapaContext({ capaKeyOrIssueKey: 'CAPA-101' });
    expect(byCapaKey.capa.capaKey).toBe('CAPA-101');
    const byJiraKey = await handlers.getActiveCapaContext({
      capaKeyOrIssueKey: byCapaKey.capa.jiraIssueKey!.toLowerCase(),
    });
    expect(byJiraKey.capa.capaKey).toBe('CAPA-101');

    // evaluate-capa-gate works with canonical manifest key `toState`
    const gateManifest = await handlers.evaluateCapaGate({
      capaKey: 'CAPA-101',
      toState: 'CLOSED',
    });
    expect(gateManifest.toState).toBe('CLOSED');
    expect(gateManifest.allowed).toBe(false);

    // check-recurrence-clusters accepts stringified integer windowDays
    const rec = await handlers.checkRecurrenceClusters({ windowDays: '30' });
    expect(rec.windowDays).toBe(30);

    // record-ai-provenance accepts comma-separated string filesTouched and payload.context fallback
    const recorded = await handlers.recordAiProvenance(
      {
        capaKey: 'CAPA-204',
        agentName: 'Claude Code',
        modelId: 'claude-sonnet-4',
        promptDigestSha256: VALID_DIGEST,
        testsPassed: true,
        summary: 'Verified manifest contract parity for AI provenance.',
        filesTouched: 'src/a.ts, src/b.ts',
      },
      { accountId: 'acc-context-verified' },
    );
    expect(recorded.recorded).toBe(true);
    expect(recorded.attestation.filesTouched).toEqual(['src/a.ts', 'src/b.ts']);
    expect(recorded.ledgerEventType).toBe('AI_PROVENANCE_ATTESTED');
  });
});
