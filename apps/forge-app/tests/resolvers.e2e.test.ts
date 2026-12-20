import { beforeEach, describe, expect, it } from 'vitest';
import {
  GENESIS_PREV_HASH,
  verifyAuditLedgerChain,
  type EvidenceLatticeResponse,
} from '@capalattice/domain-rules';
import { runMigrationsWithExecutor } from '../src/db/migrations.js';
import { CapaRepository } from '../src/db/repositories.js';
import { createUiResolverHandlers } from '../src/resolvers/uiResolver.js';
import { resetRegulatedSandbox, seedRegulatedSandbox } from '../src/services/seeder.js';
import { createTiDbStrictMock, type TiDbStrictMock } from './helpers/tidbStrictMock.js';

const FIXED_NOW = '2026-12-19T18:00:00Z';

function makeContext(accountId = 'acc-qa-director-independent-99', licenseActive?: boolean) {
  return {
    accountId,
    cloudId: 'cloud-test-1',
    ...(licenseActive !== undefined ? { license: { active: licenseActive } } : {}),
    extension: {
      project: { key: 'MED' },
      issue: { key: 'MED-101' },
      content: { id: 'conf-sop-alm-04' },
    },
  };
}

describe('Custom UI Resolver E2E (TiDB strict mock)', () => {
  let mockSql: TiDbStrictMock;
  let repo: CapaRepository;
  let resolver: ReturnType<typeof createUiResolverHandlers>;

  beforeEach(async () => {
    mockSql = createTiDbStrictMock();
    await runMigrationsWithExecutor(mockSql);
    repo = new CapaRepository(mockSql);

    resolver = createUiResolverHandlers({
      repo,
      now: () => FIXED_NOW,
      buildLattice: async (capaKey: string): Promise<EvidenceLatticeResponse> => {
        const capa = await repo.getCapaByKey(capaKey);
        if (!capa) throw new Error(`CAPA not found: ${capaKey}`);
        return {
          capa,
          discoveryMode: 'sandbox-seed',
          nodes: [{ id: capa.id, type: 'CAPA', key: capa.capaKey, label: capa.title, status: capa.fsmState }],
          edges: [],
        };
      },
      fetchConfluencePage: async (pageId: string) => ({
        id: pageId,
        title: 'SOP-ALM-04 Infusion Alarm Escalation & Silence Procedure',
        version: 9,
        storageBody: '<p>Approved revised SOP-ALM-04 alarm escalation procedure.</p>',
      }),
      seed: async (targetRepo, actorAccountId, nowIsoUtc) => {
        const res = await seedRegulatedSandbox(targetRepo, { actorAccountId, nowIsoUtc });
        return {
          seeded: res.seeded,
          alreadySeeded: res.alreadySeeded,
          seedVersion: res.seedVersion,
          scenarioCount: res.scenarioCount,
        };
      },
      reset: async (targetRepo) => {
        const res = await resetRegulatedSandbox(targetRepo);
        return { reset: res.reset, deletedCapas: res.deletedCapas };
      },
    });
  });

  it('seeds, summarizes dashboard, inspects CAPA detail, and resets cleanly', async () => {
    const seedRes = await resolver.seedSandbox({ context: makeContext('acc-judge-01') });
    expect(seedRes).toEqual({
      seeded: true,
      alreadySeeded: false,
      seedVersion: '1.0.0',
      scenarioCount: 4,
    });

    const summary = await resolver.getDashboardSummary({ context: makeContext() });
    expect(summary.totalCapas).toBe(3);
    expect(summary.criticalRpnCount).toBe(2); // CAPA-101 (336) and CAPA-204 (240)
    expect(summary.sopDriftCount).toBe(1);
    expect(summary.escalationClusters).toHaveLength(1);
    expect(summary.escalationClusters[0].clusterKey).toBe('ble-gatt-firmware::FM-BLE-DROP');
    expect(summary.escalationClusters[0].count30d).toBe(4);
    expect(summary.licenseActive).toBe(true);

    // CAPA detail falls back to extension.issue.key (MED-101 -> CAPA-101)
    const detail = await resolver.getCapaDetail({ context: makeContext() });
    expect(detail.capa.capaKey).toBe('CAPA-101');
    expect(detail.faultTree).toHaveLength(2);
    expect(detail.fmeaAssessments).toHaveLength(1);
    expect(detail.sopSnapshots).toHaveLength(1);
    expect(detail.auditLedger).toHaveLength(4);
    expect(detail.evidenceLattice.discoveryMode).toBe('sandbox-seed');
    expect(detail.latestGateEvaluation.allowed).toBe(false);

    const resetRes = await resolver.resetSandbox({ context: makeContext() });
    expect(resetRes).toEqual({ reset: true, deletedCapas: 3 });

    const emptySummary = await resolver.getDashboardSummary({ context: makeContext() });
    expect(emptySummary.totalCapas).toBe(0);
    expect(emptySummary.escalationClusters).toEqual([]);
  });

  it('saves Fault-Tree nodes and FMEA assessments with hash-chained ledger entries', async () => {
    await resolver.seedSandbox({ context: makeContext() });

    const ftResult = await resolver.saveFaultTreeNodes({
      context: makeContext('acc-eng-investigator-02'),
      payload: {
        capaKey: 'CAPA-101',
        rootCauseSummary: 'Missing 60s hardware timer interlock allowed premature silence.',
        nodes: [
          {
            id: 'ftn-101-r0',
            capaId: 'capa-uuid-101',
            nodeCode: 'SYM-01',
            nodeCategory: 'SYMPTOM',
            label: 'Alarm silenced early',
            isActionable: false,
            createdAtUtc: FIXED_NOW,
          },
          {
            id: 'ftn-101-r1',
            capaId: 'capa-uuid-101',
            parentNodeId: 'ftn-101-r0',
            nodeCode: 'DES-01',
            nodeCategory: 'DESIGN',
            label: 'Missing firmware lock timer',
            isActionable: true,
            createdAtUtc: FIXED_NOW,
          },
          {
            id: 'ftn-101-r2',
            capaId: 'capa-uuid-101',
            parentNodeId: 'ftn-101-r1',
            nodeCode: 'TST-01',
            nodeCategory: 'TEST_GAP',
            label: 'No silence-window regression test',
            isActionable: true,
            createdAtUtc: FIXED_NOW,
          },
        ],
      },
    });
    expect(ftResult.faultTree).toHaveLength(3);

    const fmeaResult = await resolver.saveFmeaAssessment({
      context: makeContext('acc-eng-investigator-02'),
      payload: {
        capaKey: 'CAPA-101',
        phase: 'RESIDUAL',
        failureModeCode: 'FM-ALM-SILENCE',
        severity: 8,
        occurrence: 2,
        detectability: 3,
        rationale: 'Firmware lock timer + HIL regression test added.',
      },
    });
    expect(fmeaResult.assessment.rpn).toBe(48);
    expect(fmeaResult.assessment.riskBand).toBe('LOW');
    expect(fmeaResult.capa.residualRpn).toBe(48);

    const chain = await resolver.verifyAuditChain({
      context: makeContext(),
      payload: { capaKey: 'CAPA-101' },
    });
    expect(chain.chainValid).toBe(true);
    expect(chain.entryCount).toBe(6); // 4 seed + FAULT_TREE_UPDATED + FMEA_UPDATED
  });

  it('promotes recurrence cluster to CAPA, re-baselines drifted SOP, and exports verified Audit Pack', async () => {
    await resolver.seedSandbox({ context: makeContext() });

    const promoted = await resolver.promoteClusterToCapa({
      context: makeContext('acc-qa-lead-05'),
      payload: {
        clusterKey: 'ble-gatt-firmware::FM-BLE-DROP',
        projectKey: 'MED',
        policyPackId: 'fda-qmsr-iso13485-capa',
      },
    });
    expect(promoted.capa.componentKey).toBe('ble-gatt-firmware');
    expect(promoted.capa.fsmState).toBe('INITIATED');

    const promotedLedger = await repo.listAuditLedger(promoted.capa.id);
    expect(promotedLedger).toHaveLength(1);
    expect(promotedLedger[0].eventType).toBe('RECURRENCE_ESCALATED');

    // Confluence SOP status initially shows drift
    const sopStatusBefore = await resolver.getConfluenceSopStatus({
      context: makeContext(),
      payload: { confluencePageId: 'conf-sop-alm-04' },
    });
    expect(sopStatusBefore.hasDrift).toBe(true);

    // Re-baseline flips status to SYNCED
    const rebaselined = await resolver.rebaselineSop({
      context: makeContext('acc-qa-director-independent-99'),
      payload: { capaKey: 'CAPA-101', confluencePageId: 'conf-sop-alm-04' },
    });
    expect(rebaselined.snapshot.driftStatus).toBe('SYNCED');
    expect(rebaselined.snapshot.baselineVersion).toBe(9);

    const sopStatusAfter = await resolver.getConfluenceSopStatus({
      context: makeContext(),
      payload: { confluencePageId: 'conf-sop-alm-04' },
    });
    expect(sopStatusAfter.hasDrift).toBe(false);

    // Export Audit Pack for CAPA-102 and verify digest & integrity
    const exported = await resolver.exportAuditPacket({
      context: makeContext(),
      payload: { capaKey: 'CAPA-102' },
    });
    expect(exported.schemaVersion).toBe('1.0.0');
    expect(exported.packetDigestSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(exported.integrity.chainValid).toBe(true);
    expect(exported.markdown).toContain('CAPA-102');
    expect(exported.html).toContain('CAPA-102');

    // Close CAPA-102 as independent QA via transitionCapaState
    const closed = await resolver.transitionCapaState({
      context: makeContext('acc-qa-director-independent-99'),
      payload: { capaKey: 'CAPA-102', toState: 'CLOSED' },
    });
    expect(closed.evaluation.allowed).toBe(true);
    expect(closed.capa.fsmState).toBe('CLOSED');

    const ledger102 = await repo.listAuditLedger('capa-uuid-102');
    expect(ledger102[ledger102.length - 1].eventType).toBe('QA_ESIGN_APPROVED');
    expect(verifyAuditLedgerChain('CAPA-102', ledger102, GENESIS_PREV_HASH).chainValid).toBe(true);
  });

  it('returns validator defaults and enforces dual-edition licensing check', async () => {
    const defaults = await resolver.getValidatorConfigDefaults();
    expect(defaults.defaultPolicyPackId).toBe('fda-qmsr-iso13485-capa');
    expect(defaults.policyPacks).toHaveLength(3);
    expect(defaults.defaults.enforceAntiHumanError).toBe(true);

    // Marketplace inactive license rejects access
    await expect(
      resolver.getDashboardSummary({ context: makeContext('acc-user', false) }),
    ).rejects.toThrow(/license is inactive/i);

    // Judge edition (omitted license object) allows access
    const summary = await resolver.getDashboardSummary({ context: makeContext('acc-user') });
    expect(summary.licenseActive).toBe(true);
    expect(summary.isEmpty).toBe(true);
    expect(summary.discoveryMode).toBe('rest-sql-fallback');
    expect(summary.recurrenceClusters).toEqual([]);
    expect(summary.policyPacks).toHaveLength(3);
    expect(defaults.policyPackId).toBe('fda-qmsr-iso13485-capa');
    expect(defaults.blockHumanErrorRca).toBe(true);
    expect(defaults.blockSopDrift).toBe(true);
    expect(defaults.minFaultTreeDepth).toBe(2);
  });

  it('returns UI-exact superset DTOs for detail, transitions, confluence byline, and partial fault-tree saves', async () => {
    await resolver.seedSandbox({ context: makeContext('acc-judge-01') });

    const summary = await resolver.getDashboardSummary({ context: makeContext() });
    expect(summary.isEmpty).toBe(false);
    expect(summary.driftedSopCount).toBe(1);
    expect(summary.chainValid).toBe(true);
    expect(summary.openViolationsCount).toBeGreaterThanOrEqual(5);
    expect(summary.selectedLattice?.capa.capaKey).toBeTruthy();

    const detail = await resolver.getCapaDetail({
      context: makeContext(),
      payload: { capaKey: 'CAPA-101' },
    });
    expect(detail.gateEvaluation.allowed).toBe(false);
    expect(detail.integrity.chainValid).toBe(true);
    expect(detail.discoveryMode).toBe('sandbox-seed');

    // UI saves Fault-Tree nodes omitting id/capaId/createdAtUtc
    const updatedDetail = await resolver.saveFaultTreeNodes({
      context: makeContext('acc-eng-01'),
      payload: {
        capaKey: 'CAPA-101',
        nodes: [
          { nodeCode: 'SYM-01', nodeCategory: 'SYMPTOM', label: 'Alarm silenced early', isActionable: false },
        ],
      },
    });
    expect(updatedDetail.capaKey).toBe('CAPA-101');
    expect(updatedDetail.integrity.chainValid).toBe(true);

    // Confluence byline status & rebaseline without explicit capaKey
    const byline = await resolver.getConfluenceSopStatus({
      context: makeContext(),
      payload: { confluencePageId: 'conf-sop-alm-04' },
    });
    expect(byline.confluencePageId).toBe('conf-sop-alm-04');
    expect(byline.linkedCapas).toHaveLength(1);
    expect(byline.linkedCapas[0].blockedByDrift).toBe(true);

    const rebased = await resolver.rebaselineSop({
      context: makeContext('acc-qa-director-independent-99'),
      payload: { confluencePageId: 'conf-sop-alm-04' },
    });
    expect('linkedCapas' in rebased && rebased.driftStatus).toBe('SYNCED');
  });
});
