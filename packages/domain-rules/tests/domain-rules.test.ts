import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  ALLOWED_FSM_TRANSITIONS,
  CAPA_FSM_STATE_LABELS,
  CAPA_FSM_STATE_ORDER,
  FMEA_RECURRENCE_THRESHOLDS,
  GENESIS_PREV_HASH,
  POLICY_PACKS,
  assertValidTransition,
  canonicalizeJson,
  classifyRiskBand,
  classifySopDrift,
  computeLedgerEntryHash,
  computeRpn,
  computeSopSha256,
  createLedgerEntry,
  detectRecurrenceClusters,
  evaluateCapaGate,
  getAllowedNextStates,
  getPolicyPack,
  getStateIndex,
  isTransitionAllowed,
  normalizeSopContent,
  sha256HexAsync,
  sha256HexSync,
  validateFaultTree,
  verifyAuditLedgerChain,
  type AiProvenanceAttestation,
  type AuditLedgerEntry,
  type CapaFsmState,
  type CapaRecord,
  type FaultTreeNode,
  type FmeaAssessment,
  type NonconformanceEvent,
  type PolicyPackId,
  type SopSnapshot,
} from '../src/index.js';

const PACKAGE_ROOT = resolve(import.meta.dirname, '..');
const REPO_ROOT = resolve(PACKAGE_ROOT, '../..');
const RULESETS_DIR = resolve(PACKAGE_ROOT, 'rulesets');
const SEED_PATH = resolve(REPO_ROOT, 'apps/forge-app/src/seed.json');

interface SeedScenario {
  scenarioId: string;
  expectedVerdict: string;
  expectedViolations?: string[];
  clusterKey?: string;
  capa?: CapaRecord;
  faultTreeNodes?: FaultTreeNode[];
  fmeaAssessments?: FmeaAssessment[];
  sopSnapshots?: SopSnapshot[];
  aiProvenance?: AiProvenanceAttestation[];
  auditLedger?: AuditLedgerEntry[];
  events?: NonconformanceEvent[];
}

interface SeedDocument {
  genesisHash: string;
  scenarios: SeedScenario[];
}

const seedDoc = JSON.parse(readFileSync(SEED_PATH, 'utf8')) as SeedDocument;

function findScenario(id: string): SeedScenario {
  const scenario = seedDoc.scenarios.find((s) => s.scenarioId === id);
  if (!scenario) {
    throw new Error(`Missing seed scenario: ${id}`);
  }
  return scenario;
}

function nodeSha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

describe('rulesets 1:1 parity and browser-safety guard', () => {
  it('matches all 3 policy pack JSON files 1:1 verbatim', () => {
    const packIds: PolicyPackId[] = [
      'fda-qmsr-iso13485-capa',
      'iec-62304-samd-change',
      'eu-dora-iso27001-soc2-change',
    ];
    for (const id of packIds) {
      const disk = JSON.parse(readFileSync(resolve(RULESETS_DIR, `${id}.json`), 'utf8'));
      expect(getPolicyPack(id)).toEqual(disk);
      expect(POLICY_PACKS[id]).toEqual(disk);
    }
  });

  it('matches fmea-recurrence-thresholds.json 1:1 verbatim', () => {
    const disk = JSON.parse(
      readFileSync(resolve(RULESETS_DIR, 'fmea-recurrence-thresholds.json'), 'utf8'),
    );
    expect(FMEA_RECURRENCE_THRESHOLDS).toEqual(disk);
  });

  it('throws for an unknown policy pack ID', () => {
    expect(() => getPolicyPack('unknown-pack' as PolicyPackId)).toThrow(/Unknown policy pack ID/);
  });

  it('contains zero node:* imports anywhere in src/', () => {
    const srcDir = resolve(PACKAGE_ROOT, 'src');
    const files = readdirSync(srcDir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(8);
    for (const file of files) {
      const content = readFileSync(resolve(srcDir, file), 'utf8');
      expect(content, `${file} must not import node:*`).not.toMatch(/from\s+['"]node:/);
      expect(content, `${file} must not require node:*`).not.toMatch(/require\(['"]node:/);
    }
  });
});

describe('fsm', () => {
  it('exposes exact 7-state order and labels', () => {
    expect(CAPA_FSM_STATE_ORDER).toEqual([
      'INITIATED',
      'CONTAINMENT',
      'ROOT_CAUSE_ANALYSIS',
      'ACTION_PLAN',
      'IMPLEMENTATION',
      'EFFECTIVENESS_VERIFICATION',
      'CLOSED',
    ]);
    for (const state of CAPA_FSM_STATE_ORDER) {
      expect(CAPA_FSM_STATE_LABELS[state].length).toBeGreaterThan(0);
      expect(getStateIndex(state)).toBe(CAPA_FSM_STATE_ORDER.indexOf(state));
    }
  });

  it('returns defensive copies from getAllowedNextStates', () => {
    const next = getAllowedNextStates('ACTION_PLAN');
    expect(next).toEqual(ALLOWED_FSM_TRANSITIONS.ACTION_PLAN);
    next.push('CLOSED');
    expect(ALLOWED_FSM_TRANSITIONS.ACTION_PLAN).not.toContain('CLOSED');
  });

  it('validates allowed and disallowed transitions', () => {
    expect(isTransitionAllowed('INITIATED', 'CONTAINMENT')).toBe(true);
    expect(isTransitionAllowed('ACTION_PLAN', 'ROOT_CAUSE_ANALYSIS')).toBe(true);
    expect(isTransitionAllowed('EFFECTIVENESS_VERIFICATION', 'CLOSED')).toBe(true);
    expect(isTransitionAllowed('ROOT_CAUSE_ANALYSIS', 'CLOSED')).toBe(false);
    expect(isTransitionAllowed('CLOSED', 'INITIATED')).toBe(false);

    expect(() => assertValidTransition('IMPLEMENTATION', 'EFFECTIVENESS_VERIFICATION')).not.toThrow();
    expect(() => assertValidTransition('CLOSED', 'ACTION_PLAN')).toThrow(/terminal state/);
  });
});

describe('faultTree', () => {
  const pack = getPolicyPack('fda-qmsr-iso13485-capa');

  const makeNode = (
    id: string,
    nodeCategory: FaultTreeNode['nodeCategory'],
    parentNodeId?: string,
  ): FaultTreeNode => ({
    id,
    capaId: 'capa-test',
    parentNodeId,
    nodeCode: id.toUpperCase(),
    nodeCategory,
    label: `Node ${id}`,
    isActionable: nodeCategory !== 'SYMPTOM',
    createdAtUtc: '2026-12-01T00:00:00Z',
  });

  it('handles empty and single-root trees cleanly', () => {
    const empty = validateFaultTree([], pack);
    expect(empty.causalDepth).toBe(0);
    expect(empty.hasCycle).toBe(false);
    expect(empty.hasSystemicNode).toBe(false);

    const single = validateFaultTree([makeNode('root', 'SYMPTOM')], pack);
    expect(single.causalDepth).toBe(0);
    expect(single.rootNodeIds).toEqual(['root']);
  });

  it('computes maxEdgesFromRoot across branching DAG', () => {
    const nodes = [
      makeNode('sym', 'SYMPTOM'),
      makeNode('b1', 'HUMAN_FACTOR', 'sym'),
      makeNode('b2', 'DESIGN', 'sym'),
      makeNode('b3', 'PROCESS', 'b2'),
      makeNode('b4', 'TEST_GAP', 'b3'),
    ];
    const result = validateFaultTree(nodes, pack);
    expect(result.causalDepth).toBe(3);
    expect(result.hasCycle).toBe(false);
    expect(result.orphanNodeIds).toEqual([]);
    expect(result.hasSystemicNode).toBe(true);
  });

  it('detects 2-node cycles, disconnected 3-node cycles, and self-loops', () => {
    const twoCycle = validateFaultTree(
      [makeNode('a', 'PROCESS', 'b'), makeNode('b', 'DESIGN', 'a')],
      pack,
    );
    expect(twoCycle.hasCycle).toBe(true);
    expect(twoCycle.cycleNodeIds.length).toBeGreaterThanOrEqual(1);

    const disconnectedCycle = validateFaultTree(
      [
        makeNode('root', 'SYMPTOM'),
        makeNode('x', 'PROCESS', 'z'),
        makeNode('y', 'DESIGN', 'x'),
        makeNode('z', 'TOOLING', 'y'),
      ],
      pack,
    );
    expect(disconnectedCycle.hasCycle).toBe(true);
    expect(disconnectedCycle.causalDepth).toBe(0);

    const selfLoop = validateFaultTree([makeNode('self', 'PROCESS', 'self')], pack);
    expect(selfLoop.hasCycle).toBe(true);
    expect(selfLoop.cycleNodeIds).toContain('self');
  });

  it('detects orphan nodes whose parentNodeId is missing', () => {
    const nodes = [
      makeNode('sym', 'SYMPTOM'),
      makeNode('orphan', 'DESIGN', 'missing-parent'),
    ];
    const result = validateFaultTree(nodes, pack);
    expect(result.orphanNodeIds).toEqual(['orphan']);
  });

  it('triggers anti-superficial RCA only when banned phrase accompanies shallow or non-systemic tree', () => {
    const shallowTree = [
      makeNode('sym', 'SYMPTOM'),
      makeNode('hf', 'HUMAN_FACTOR', 'sym'),
    ];
    const deepSystemicTree = [
      makeNode('sym', 'SYMPTOM'),
      makeNode('des', 'DESIGN', 'sym'),
      makeNode('tst', 'TEST_GAP', 'des'),
    ];
    const deepHumanOnlyTree = [
      makeNode('sym', 'SYMPTOM'),
      makeNode('hf1', 'HUMAN_FACTOR', 'sym'),
      makeNode('hf2', 'HUMAN_FACTOR', 'hf1'),
    ];

    expect(validateFaultTree(shallowTree, pack, 'Root cause: HUMAN ERROR on line').isSuperficialRca).toBe(
      true,
    );
    expect(
      validateFaultTree(deepHumanOnlyTree, pack, 'Resolved after retrain operator session')
        .isSuperficialRca,
    ).toBe(true);
    expect(
      validateFaultTree(
        deepSystemicTree,
        pack,
        'Initial report cited human error, but true cause was missing interlock design.',
      ).isSuperficialRca,
    ).toBe(false);
  });
});

describe('fmea', () => {
  it('computes RPN and validates 1..10 integer bounds', () => {
    expect(computeRpn(1, 1, 1)).toBe(1);
    expect(computeRpn(8, 7, 6)).toBe(336);
    expect(computeRpn(10, 10, 10)).toBe(1000);

    expect(() => computeRpn(0, 5, 5)).toThrow(RangeError);
    expect(() => computeRpn(11, 5, 5)).toThrow(RangeError);
    expect(() => computeRpn(5.5, 5, 5)).toThrow(RangeError);
  });

  it('classifies exact risk band boundaries', () => {
    expect(classifyRiskBand(1)).toBe('LOW');
    expect(classifyRiskBand(59)).toBe('LOW');
    expect(classifyRiskBand(60)).toBe('MEDIUM');
    expect(classifyRiskBand(119)).toBe('MEDIUM');
    expect(classifyRiskBand(120)).toBe('HIGH');
    expect(classifyRiskBand(199)).toBe('HIGH');
    expect(classifyRiskBand(200)).toBe('CRITICAL');
    expect(classifyRiskBand(1000)).toBe('CRITICAL');

    expect(() => classifyRiskBand(0)).toThrow(RangeError);
    expect(() => classifyRiskBand(1001)).toThrow(RangeError);
    expect(() => classifyRiskBand(10.2)).toThrow(RangeError);
  });

  it('detects 30d, 90d, and severity >= 9 recurrence escalations', () => {
    const now = '2026-12-19T18:00:00Z';
    const makeEvent = (key: string, comp: string, fm: string, sev: number, occurredAtUtc: string): NonconformanceEvent => ({
      id: key,
      eventKey: key,
      sourceSystem: 'JSM',
      componentKey: comp,
      failureModeCode: fm,
      severity: sev,
      summary: `Event ${key}`,
      occurredAtUtc,
      isSandboxSeed: false,
    });

    const events: NonconformanceEvent[] = [
      // 90d threshold trigger (5 events within 90d, only 2 within 30d)
      makeEvent('E1', 'comp-90d', 'FM-1', 4, '2026-10-05T00:00:00Z'),
      makeEvent('E2', 'comp-90d', 'FM-1', 4, '2026-10-20T00:00:00Z'),
      makeEvent('E3', 'comp-90d', 'FM-1', 4, '2026-11-05T00:00:00Z'),
      makeEvent('E4', 'comp-90d', 'FM-1', 4, '2026-12-01T00:00:00Z'),
      makeEvent('E5', 'comp-90d', 'FM-1', 5, '2026-12-10T00:00:00Z'),
      // Critical single event
      makeEvent('C1', 'comp-crit', 'FM-2', 9, '2026-12-18T00:00:00Z'),
      // Non-escalating (1 old >90d, 1 recent, 1 future)
      makeEvent('N0', 'comp-low', 'FM-3', 3, '2026-08-01T00:00:00Z'),
      makeEvent('N1', 'comp-low', 'FM-3', 5, '2026-12-15T00:00:00Z'),
      makeEvent('N2', 'comp-low', 'FM-3', 4, '2026-12-25T00:00:00Z'),
    ];

    const clusters = detectRecurrenceClusters(events, now);
    expect(clusters).toHaveLength(3);

    const c90 = clusters.find((c) => c.clusterKey === 'comp-90d::FM-1');
    expect(c90?.count30d).toBe(2);
    expect(c90?.count90d).toBe(5);
    expect(c90?.escalationRequired).toBe(true);

    const crit = clusters.find((c) => c.clusterKey === 'comp-crit::FM-2');
    expect(crit?.count30d).toBe(1);
    expect(crit?.maxSeverity).toBe(9);
    expect(crit?.escalationRequired).toBe(true);

    const low = clusters.find((c) => c.clusterKey === 'comp-low::FM-3');
    expect(low?.count30d).toBe(1);
    expect(low?.count90d).toBe(1);
    expect(low?.escalationRequired).toBe(false);
  });
});

describe('ledger & canonical SHA-256', () => {
  it('canonicalizes nested objects with sorted keys and omits undefined', () => {
    const out = canonicalizeJson({
      z: 1,
      a: { d: undefined, c: [3, { y: true, x: 'hi' }], b: null },
      m: undefined,
    });
    expect(out).toBe('{"a":{"b":null,"c":[3,{"x":"hi","y":true}]},"z":1}');
  });

  it('matches node:crypto SHA-256 across ASCII, multi-block, and UTF-8 vectors', async () => {
    const vectors = [
      '',
      'abc',
      'a'.repeat(55),
      'a'.repeat(56),
      'a'.repeat(64),
      'a'.repeat(130),
      'FDA QMSR §820.100 - café 日本語 🚨',
      JSON.stringify({ msg: 'héllo wörld', nested: [1, 2, 'αβγ'] }),
    ];

    for (const input of vectors) {
      const expected = nodeSha256(input);
      expect(sha256HexSync(input)).toBe(expected);
      expect(await sha256HexAsync(input)).toBe(expected);
    }
  });

  it('verifies empty chain, created chain, and detects tampering at exact seq', () => {
    expect(verifyAuditLedgerChain('CAPA-EMPTY', [], GENESIS_PREV_HASH, '2026-12-19T00:00:00Z')).toEqual({
      capaKey: 'CAPA-EMPTY',
      entryCount: 0,
      chainValid: true,
      genesisHash: GENESIS_PREV_HASH,
      headHash: GENESIS_PREV_HASH,
      verifiedAtUtc: '2026-12-19T00:00:00Z',
    });

    const e1 = createLedgerEntry({
      id: 'id-1',
      capaId: 'capa-1',
      seq: 1,
      eventType: 'CAPA_CREATED',
      actorAccountId: 'actor-a',
      payload: { initialRpn: 240, note: 'init' },
      prevEntryHash: GENESIS_PREV_HASH,
      recordedAtUtc: '2026-12-01T00:00:00Z',
    });
    const e2 = createLedgerEntry({
      id: 'id-2',
      capaId: 'capa-1',
      seq: 2,
      eventType: 'FMEA_UPDATED',
      actorAccountId: 'actor-a',
      payload: { residualRpn: 48 },
      prevEntryHash: e1.entryHash,
      recordedAtUtc: '2026-12-02T00:00:00Z',
    });
    const e3 = createLedgerEntry({
      id: 'id-3',
      capaId: 'capa-1',
      seq: 3,
      eventType: 'QA_ESIGN_APPROVED',
      actorAccountId: 'qa-independent',
      payload: { decision: 'APPROVED' },
      prevEntryHash: e2.entryHash,
      recordedAtUtc: '2026-12-10T00:00:00Z',
    });

    expect(verifyAuditLedgerChain('CAPA-1', [e1, e2, e3]).chainValid).toBe(true);

    // 1-byte payload tamper at seq 2
    const payloadTampered = [
      e1,
      { ...e2, payload: { residualRpn: 49 } },
      e3,
    ];
    const rPayload = verifyAuditLedgerChain('CAPA-1', payloadTampered);
    expect(rPayload.chainValid).toBe(false);
    expect(rPayload.brokenAtSeq).toBe(2);

    // Actor tamper at seq 1
    const actorTampered = [{ ...e1, actorAccountId: 'actor-b' }, e2, e3];
    const rActor = verifyAuditLedgerChain('CAPA-1', actorTampered);
    expect(rActor.chainValid).toBe(false);
    expect(rActor.brokenAtSeq).toBe(1);

    // Timestamp tamper at seq 3
    const tsTampered = [e1, e2, { ...e3, recordedAtUtc: '2026-12-10T00:00:01Z' }];
    const rTs = verifyAuditLedgerChain('CAPA-1', tsTampered);
    expect(rTs.chainValid).toBe(false);
    expect(rTs.brokenAtSeq).toBe(3);

    // Broken prevEntryHash link at seq 2
    const linkBroken = [e1, { ...e2, prevEntryHash: 'f'.repeat(64) }, e3];
    const rLink = verifyAuditLedgerChain('CAPA-1', linkBroken);
    expect(rLink.chainValid).toBe(false);
    expect(rLink.brokenAtSeq).toBe(2);

    // Non-contiguous seq
    const seqGap = [e1, { ...e2, seq: 4 }, e3];
    const rGap = verifyAuditLedgerChain('CAPA-1', seqGap);
    expect(rGap.chainValid).toBe(false);
    expect(rGap.brokenAtSeq).toBe(4);
  });
});

describe('drift', () => {
  it('normalizes HTML/Confluence XML and entities consistently', () => {
    const raw =
      '<ac:structured-macro><style>.x{}</style><p>Alarm &amp; Escalation&nbsp;&mdash;&nbsp;v1</p><div>  Step &lt;1&gt; &#39;verify&#39;</div></ac:structured-macro>';
    expect(normalizeSopContent(raw)).toBe("Alarm & Escalation &mdash; v1 Step <1> 'verify'");
  });

  it('computes SOP SHA-256 matching node:crypto on normalized text', () => {
    const html = '<h1>SOP-ALM-04</h1>\n  <p>Wait   60s &amp; verify.</p>';
    const expected = nodeSha256('SOP-ALM-04 Wait 60s & verify.');
    expect(computeSopSha256(html)).toBe(expected);
  });

  it('classifies drift statuses accurately', () => {
    const hashA = 'a'.repeat(64);
    const hashB = 'b'.repeat(64);
    expect(classifySopDrift(hashA, hashA.toUpperCase())).toBe('SYNCED');
    expect(classifySopDrift(hashA, hashB)).toBe('DRIFT_DETECTED');
    expect(classifySopDrift('', hashA)).toBe('UNVERIFIED');
    expect(classifySopDrift(hashA, undefined)).toBe('UNVERIFIED');
  });
});

describe('seed.json parity - 11/11 SHA-256 hashes & all 4 scenario verdicts', () => {
  it('matches 11/11 exact SHA-256 audit ledger entry hashes and validates all 3 chains', () => {
    let totalEntriesChecked = 0;

    for (const scenario of seedDoc.scenarios) {
      if (!scenario.auditLedger || !scenario.capa) {
        continue;
      }

      for (const entry of scenario.auditLedger) {
        const computed = computeLedgerEntryHash(entry.prevEntryHash, {
          actorAccountId: entry.actorAccountId,
          capaId: entry.capaId,
          eventType: entry.eventType,
          payload: entry.payload,
          recordedAtUtc: entry.recordedAtUtc,
          seq: entry.seq,
        });
        expect(computed, `${scenario.scenarioId} seq=${entry.seq}`).toBe(entry.entryHash);
        totalEntriesChecked += 1;
      }

      const report = verifyAuditLedgerChain(
        scenario.capa.capaKey,
        scenario.auditLedger,
        seedDoc.genesisHash,
        '2026-12-19T18:00:00Z',
      );
      expect(report.chainValid, scenario.scenarioId).toBe(true);
      expect(report.entryCount).toBe(scenario.auditLedger.length);
      expect(report.headHash).toBe(scenario.auditLedger[scenario.auditLedger.length - 1].entryHash);
    }

    expect(totalEntriesChecked).toBe(11);
  });

  it('S1_QMSR_BLOCKED (CAPA-101) produces exact 4 expected violations', () => {
    const s1 = findScenario('S1_QMSR_BLOCKED');
    const result = evaluateCapaGate({
      capa: s1.capa!,
      toState: 'CLOSED',
      faultTreeNodes: s1.faultTreeNodes!,
      fmeaAssessments: s1.fmeaAssessments,
      sopSnapshots: s1.sopSnapshots!,
      aiProvenance: s1.aiProvenance!,
      evaluatedAtUtc: '2026-12-18T11:15:00Z',
    });

    expect(result.allowed).toBe(false);
    expect(result.violations.map((v) => v.code)).toEqual(s1.expectedViolations);
    expect(result.faultTreeDepth).toBe(1);
    expect(result.hasSystemicNode).toBe(false);
    expect(result.hasCycle).toBe(false);
    expect(result.sopDriftCount).toBe(1);
    expect(result.sodSatisfied).toBe(false);
  });

  it('S2_IEC62304_PASSED (CAPA-102) passes with zero violations', () => {
    const s2 = findScenario('S2_IEC62304_PASSED');
    const result = evaluateCapaGate({
      capa: s2.capa!,
      toState: 'CLOSED',
      faultTreeNodes: s2.faultTreeNodes!,
      fmeaAssessments: s2.fmeaAssessments,
      sopSnapshots: s2.sopSnapshots!,
      aiProvenance: s2.aiProvenance!,
      evaluatedAtUtc: '2026-12-17T13:05:00Z',
    });

    expect(result.allowed).toBe(true);
    expect(result.violations).toEqual([]);
    expect(result.faultTreeDepth).toBe(2);
    expect(result.hasSystemicNode).toBe(true);
    expect(result.aiProvenanceVerified).toBe(true);
    expect(result.sodSatisfied).toBe(true);
    expect(result.voeElapsedDays).toBe(15);
  });

  it('S3_RECURRENCE_CLUSTER_ESCALATION (NC-CLUSTER-09) triggers escalation with count30d === 4', () => {
    const s3 = findScenario('S3_RECURRENCE_CLUSTER_ESCALATION');
    const clusters = detectRecurrenceClusters(s3.events!, '2026-12-19T18:00:00Z');
    expect(clusters).toHaveLength(1);
    expect(clusters[0].clusterKey).toBe(s3.clusterKey);
    expect(clusters[0].count30d).toBe(4);
    expect(clusters[0].count90d).toBe(4);
    expect(clusters[0].maxSeverity).toBe(8);
    expect(clusters[0].escalationRequired).toBe(true);
    expect(clusters[0].eventKeys).toEqual(['SUP-4501', 'SUP-4514', 'SUP-4532', 'SUP-4549']);
  });

  it('S4_DORA_AI_PROVENANCE_BLOCKED (CAPA-204) blocks solely with AI_PROVENANCE_MISSING', () => {
    const s4 = findScenario('S4_DORA_AI_PROVENANCE_BLOCKED');
    const result = evaluateCapaGate({
      capa: s4.capa!,
      toState: 'EFFECTIVENESS_VERIFICATION',
      faultTreeNodes: s4.faultTreeNodes!,
      fmeaAssessments: s4.fmeaAssessments,
      sopSnapshots: s4.sopSnapshots!,
      aiProvenance: s4.aiProvenance!,
      evaluatedAtUtc: '2026-12-18T17:45:00Z',
    });

    expect(result.allowed).toBe(false);
    expect(result.violations.map((v) => v.code)).toEqual(['AI_PROVENANCE_MISSING']);
    expect(result.aiProvenanceVerified).toBe(false);
    expect(result.sodSatisfied).toBe(true);
    expect(result.sopDriftCount).toBe(0);
  });
});

describe('policyEvaluator edge cases', () => {
  const s2 = findScenario('S2_IEC62304_PASSED');

  it('enforces strict FSM transition matrix when requested', () => {
    const s1 = findScenario('S1_QMSR_BLOCKED');
    const result = evaluateCapaGate({
      capa: s1.capa!,
      toState: 'CLOSED' as CapaFsmState,
      faultTreeNodes: s1.faultTreeNodes!,
      sopSnapshots: s1.sopSnapshots!,
      aiProvenance: s1.aiProvenance!,
      enforceStrictTransitionMatrix: true,
    });
    expect(result.violations.map((v) => v.code)).toContain('INVALID_FSM_TRANSITION');
  });

  it('blocks when VoE window is still active', () => {
    const result = evaluateCapaGate({
      capa: s2.capa!,
      toState: 'CLOSED',
      faultTreeNodes: s2.faultTreeNodes!,
      sopSnapshots: s2.sopSnapshots!,
      aiProvenance: s2.aiProvenance!,
      evaluatedAtUtc: '2026-12-10T09:10:00Z',
    });
    expect(result.allowed).toBe(false);
    expect(result.voeElapsedDays).toBe(8);
    expect(result.violations.map((v) => v.code)).toEqual(['VOE_WINDOW_ACTIVE']);
  });

  it('blocks when residual RPN exceeds ceiling or fails to decrease', () => {
    const result = evaluateCapaGate({
      capa: { ...s2.capa!, residualRpn: 120 },
      toState: 'CLOSED',
      faultTreeNodes: s2.faultTreeNodes!,
      sopSnapshots: s2.sopSnapshots!,
      aiProvenance: s2.aiProvenance!,
      evaluatedAtUtc: '2026-12-17T13:05:00Z',
    });
    expect(result.allowed).toBe(false);
    expect(result.violations.map((v) => v.code)).toEqual(['RESIDUAL_RPN_EXCEEDS_CEILING']);

    const nonReduced = evaluateCapaGate({
      capa: { ...s2.capa!, initialRpn: 56, residualRpn: 56 },
      toState: 'CLOSED',
      faultTreeNodes: s2.faultTreeNodes!,
      sopSnapshots: s2.sopSnapshots!,
      aiProvenance: s2.aiProvenance!,
      evaluatedAtUtc: '2026-12-17T13:05:00Z',
    });
    expect(nonReduced.violations.map((v) => v.code)).toEqual(['RESIDUAL_RPN_EXCEEDS_CEILING']);
  });

  it('blocks AI provenance when attestation exists with testsPassed=false', () => {
    const result = evaluateCapaGate({
      capa: s2.capa!,
      toState: 'CLOSED',
      faultTreeNodes: s2.faultTreeNodes!,
      sopSnapshots: s2.sopSnapshots!,
      aiProvenance: [{ ...s2.aiProvenance![0], testsPassed: false }],
      evaluatedAtUtc: '2026-12-17T13:05:00Z',
    });
    expect(result.allowed).toBe(false);
    expect(result.violations.map((v) => v.code)).toEqual(['AI_PROVENANCE_MISSING']);
  });

  it('blocks closing actor who matches investigatorAccountId', () => {
    const result = evaluateCapaGate({
      capa: s2.capa!,
      toState: 'CLOSED',
      faultTreeNodes: s2.faultTreeNodes!,
      sopSnapshots: s2.sopSnapshots!,
      aiProvenance: s2.aiProvenance!,
      actorAccountId: s2.capa!.investigatorAccountId,
      evaluatedAtUtc: '2026-12-17T13:05:00Z',
    });
    expect(result.allowed).toBe(false);
    expect(result.sodSatisfied).toBe(false);
    expect(result.violations.map((v) => v.code)).toEqual(['SOD_VIOLATION_PART11']);
  });

  it('blocks unlinked recurrence occurring during active VoE window when closing', () => {
    const result = evaluateCapaGate({
      capa: s2.capa!,
      toState: 'CLOSED',
      faultTreeNodes: s2.faultTreeNodes!,
      sopSnapshots: s2.sopSnapshots!,
      aiProvenance: s2.aiProvenance!,
      evaluatedAtUtc: '2026-12-17T13:05:00Z',
      recurrenceEvents: [
        {
          id: 'rec-1',
          eventKey: 'MED-999',
          sourceSystem: 'JSM',
          componentKey: s2.capa!.componentKey,
          failureModeCode: 'FM-BAT-SAG',
          severity: 6,
          summary: 'Duplicate cold-start flicker during VoE',
          occurredAtUtc: '2026-12-10T12:00:00Z',
          isSandboxSeed: false,
        },
      ],
    });
    expect(result.allowed).toBe(false);
    expect(result.violations.map((v) => v.code)).toEqual(['RECURRENCE_DURING_VOE']);
  });
});
