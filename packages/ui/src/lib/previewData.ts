import {
  GENESIS_PREV_HASH,
  type AuditLedgerEntry,
  type CapaDetail,
  type CapaRecord,
  type ConfluenceSopStatus,
  type DashboardSummary,
  type EvidencePacket,
  type FaultTreeNode,
  type FmeaAssessment,
  type GateEvaluationResult,
  type LedgerEventType,
  type NonconformanceEvent,
  type PolicyPackDescriptor,
  type RecurrenceCluster,
  type SopSnapshot,
  type ValidatorConfig,
} from '../types/contracts';
import { entryHashPreimage, sha256Hex } from './hashChain';

export const POLICY_PACKS: PolicyPackDescriptor[] = [
  {
    id: 'fda-qmsr-iso13485-capa',
    name: 'FDA QMSR / ISO 13485 CAPA',
    standards: '21 CFR 820 (QMSR) · ISO 13485 §8.5.2 · 21 CFR Part 11',
    summary:
      'Blocks superficial human-error RCAs, requires depth ≥ 2 systemic Fault-Tree nodes, enforces SOP SHA-256 baseline sync, and mandates independent QA sign-off (SoD).',
    defaultMaxResidualRpn: 120,
    minFaultTreeDepth: 2,
  },
  {
    id: 'iec-62304-samd-change',
    name: 'IEC 62304 SaMD Change Control',
    standards: 'IEC 62304 §5.5–§6.2 · ISO 14971 Risk Management',
    summary:
      'Verifies residual FMEA RPN reduction after firmware or SaMD changes, requires traceable verification tests, and checks AI-assisted change provenance.',
    defaultMaxResidualRpn: 100,
    minFaultTreeDepth: 2,
  },
  {
    id: 'eu-dora-iso27001-soc2-change',
    name: 'EU DORA / ISO 27001 / SOC 2',
    standards: 'DORA Art. 9(4)(e) · ISO 27001 A.8.32 · SOC 2 CC8.1',
    summary:
      'Requires AI-coding provenance attestation (prompt digest, files touched, tests passed) before closing emergency hotfixes or critical ICT changes.',
    defaultMaxResidualRpn: 140,
    minFaultTreeDepth: 2,
  },
];

const BASE_CAPAS: CapaRecord[] = [
  {
    id: 'capa-101',
    capaKey: 'CAPA-101',
    jiraIssueKey: 'MED-101',
    projectKey: 'MED',
    title: 'Infusion Pump Alarm Silence Timeout Bug',
    componentKey: 'infusion-alarm-ui',
    policyPackId: 'fda-qmsr-iso13485-capa',
    safetyClass: 'CLASS_C',
    fsmState: 'ROOT_CAUSE_ANALYSIS',
    rootCauseSummary: 'Operator dismissed the audible alarm alert during shift handoff.',
    containmentSummary: 'Issued field safety bulletin v2.3-B and locked remote silence override.',
    voeCriteria: 'Zero repeat unacknowledged silence events over 30 consecutive clinical days.',
    voeMinWindowDays: 30,
    investigatorAccountId: 'acct-eng-lead',
    implementerAccountId: 'acct-fw-dev',
    qaApproverAccountId: 'acct-eng-lead',
    initialRpn: 336,
    aiAssisted: false,
    isSandboxSeed: true,
    createdAtUtc: '2026-12-01T09:12:00Z',
    updatedAtUtc: '2026-12-18T14:22:00Z',
  },
  {
    id: 'capa-102',
    capaKey: 'CAPA-102',
    jiraIssueKey: 'MED-102',
    projectKey: 'MED',
    title: 'Battery Telemetry Threshold Drift (v4.1)',
    componentKey: 'battery-telemetry-fw',
    policyPackId: 'iec-62304-samd-change',
    safetyClass: 'CLASS_B',
    fsmState: 'CLOSED',
    rootCauseSummary: 'ADC reference calibration lacked temperature-compensated lookup table.',
    containmentSummary: 'Throttled rapid charge notifications and deployed diagnostic telemetry flag.',
    voeCriteria: 'SOC prediction error < 2.5% across 1,000 thermal cycles.',
    voeMinWindowDays: 14,
    voeStartedAtUtc: '2026-12-02T00:00:00Z',
    investigatorAccountId: 'acct-systems-eng',
    implementerAccountId: 'acct-fw-dev',
    qaApproverAccountId: 'acct-qa-director',
    initialRpn: 280,
    residualRpn: 56,
    aiAssisted: true,
    isSandboxSeed: true,
    createdAtUtc: '2026-11-18T11:00:00Z',
    updatedAtUtc: '2026-12-17T16:40:00Z',
  },
  {
    id: 'capa-204',
    capaKey: 'CAPA-204',
    jiraIssueKey: 'FIN-204',
    projectKey: 'FIN',
    title: 'Payment Settlement AI Emergency Hotfix',
    componentKey: 'settlement-router',
    policyPackId: 'eu-dora-iso27001-soc2-change',
    safetyClass: 'DORA_CRITICAL',
    fsmState: 'EFFECTIVENESS_VERIFICATION',
    rootCauseSummary: 'Idempotency key TTL race under burst retry queue.',
    containmentSummary: 'Rolled back retry concurrency from 32 to 8 workers.',
    voeCriteria: 'Zero duplicate settlement instructions across 72h peak load.',
    voeMinWindowDays: 3,
    voeStartedAtUtc: '2026-12-16T08:00:00Z',
    investigatorAccountId: 'acct-sre-oncall',
    implementerAccountId: 'acct-ai-coder',
    qaApproverAccountId: 'acct-risk-officer',
    initialRpn: 240,
    residualRpn: 90,
    aiAssisted: true,
    isSandboxSeed: true,
    createdAtUtc: '2026-12-14T22:15:00Z',
    updatedAtUtc: '2026-12-18T10:05:00Z',
  },
];

const BASE_FAULT_TREES: Record<string, FaultTreeNode[]> = {
  'capa-101': [
    {
      id: 'ft-101-1',
      capaId: 'capa-101',
      nodeCode: 'FT-1',
      nodeCategory: 'SYMPTOM',
      label: 'Infusion pump alarm remained muted for 90s during handoff',
      isActionable: false,
      createdAtUtc: '2026-12-01T10:00:00Z',
    },
    {
      id: 'ft-101-2',
      capaId: 'capa-101',
      parentNodeId: 'ft-101-1',
      nodeCode: 'FT-2',
      nodeCategory: 'HUMAN_FACTOR',
      label: 'Human error: operator dismissed alert without re-arming timer',
      isActionable: false,
      createdAtUtc: '2026-12-01T10:15:00Z',
    },
  ],
  'capa-102': [
    {
      id: 'ft-102-1',
      capaId: 'capa-102',
      nodeCode: 'FT-1',
      nodeCategory: 'SYMPTOM',
      label: 'Low-battery warning fired 18% early in cold transport',
      isActionable: false,
      createdAtUtc: '2026-11-19T08:00:00Z',
    },
    {
      id: 'ft-102-2',
      capaId: 'capa-102',
      parentNodeId: 'ft-102-1',
      nodeCode: 'FT-2',
      nodeCategory: 'DESIGN',
      label: 'Static voltage lookup table omitted thermal derating curve',
      isActionable: true,
      linkedTaskKey: 'MED-145',
      createdAtUtc: '2026-11-19T09:10:00Z',
    },
    {
      id: 'ft-102-3',
      capaId: 'capa-102',
      parentNodeId: 'ft-102-2',
      nodeCode: 'FT-3',
      nodeCategory: 'TEST_GAP',
      label: 'HIL chamber regression suite lacked < 5°C discharge profile',
      isActionable: true,
      linkedTaskKey: 'MED-149',
      createdAtUtc: '2026-11-19T10:20:00Z',
    },
  ],
  'capa-204': [
    {
      id: 'ft-204-1',
      capaId: 'capa-204',
      nodeCode: 'FT-1',
      nodeCategory: 'SYMPTOM',
      label: 'Duplicate ISO 20022 settlement instruction during burst retry',
      isActionable: false,
      createdAtUtc: '2026-12-15T01:00:00Z',
    },
    {
      id: 'ft-204-2',
      capaId: 'capa-204',
      parentNodeId: 'ft-204-1',
      nodeCode: 'FT-2',
      nodeCategory: 'PROCESS',
      label: 'Emergency hotfix bypassed automated provenance check in CI',
      isActionable: true,
      linkedTaskKey: 'FIN-211',
      createdAtUtc: '2026-12-15T02:10:00Z',
    },
    {
      id: 'ft-204-3',
      capaId: 'capa-204',
      parentNodeId: 'ft-204-2',
      nodeCode: 'FT-3',
      nodeCategory: 'TOOLING',
      label: 'Idempotency store lacked monotonic lease fencing token',
      isActionable: true,
      linkedTaskKey: 'FIN-214',
      createdAtUtc: '2026-12-15T02:45:00Z',
    },
  ],
};

const BASE_FMEA: FmeaAssessment[] = [
  {
    id: 'fmea-101-init',
    capaId: 'capa-101',
    phase: 'INITIAL',
    failureModeCode: 'ALM-SILENCE-90S',
    severity: 8,
    occurrence: 7,
    detectability: 6,
    rpn: 336,
    riskBand: 'CRITICAL',
    rationale: 'Unacknowledged clinical alarm during shift handoff.',
    assessedBy: 'acct-eng-lead',
    assessedAtUtc: '2026-12-01T10:30:00Z',
  },
  {
    id: 'fmea-102-init',
    capaId: 'capa-102',
    phase: 'INITIAL',
    failureModeCode: 'BAT-ADC-DRIFT',
    severity: 7,
    occurrence: 8,
    detectability: 5,
    rpn: 280,
    riskBand: 'CRITICAL',
    rationale: 'Cold ambient drift triggered premature power-save mode.',
    assessedBy: 'acct-systems-eng',
    assessedAtUtc: '2026-11-19T08:45:00Z',
  },
  {
    id: 'fmea-102-res',
    capaId: 'capa-102',
    phase: 'RESIDUAL',
    failureModeCode: 'BAT-ADC-DRIFT',
    severity: 7,
    occurrence: 2,
    detectability: 4,
    rpn: 56,
    riskBand: 'LOW',
    rationale: 'Thermal lookup table + HIL regression cut occurrence by 75%.',
    assessedBy: 'acct-qa-director',
    assessedAtUtc: '2026-12-16T12:00:00Z',
  },
  {
    id: 'fmea-204-init',
    capaId: 'capa-204',
    phase: 'INITIAL',
    failureModeCode: 'SET-DUP-RETRY',
    severity: 8,
    occurrence: 6,
    detectability: 5,
    rpn: 240,
    riskBand: 'HIGH',
    rationale: 'Retry burst produced duplicate settlement messages.',
    assessedBy: 'acct-sre-oncall',
    assessedAtUtc: '2026-12-15T03:00:00Z',
  },
  {
    id: 'fmea-204-res',
    capaId: 'capa-204',
    phase: 'RESIDUAL',
    failureModeCode: 'SET-DUP-RETRY',
    severity: 6,
    occurrence: 3,
    detectability: 5,
    rpn: 90,
    riskBand: 'MEDIUM',
    rationale: 'Monotonic lease token prevents duplicate commit.',
    assessedBy: 'acct-risk-officer',
    assessedAtUtc: '2026-12-17T11:30:00Z',
  },
];

const BASE_SOPS: SopSnapshot[] = [
  {
    id: 'sop-alm-04',
    capaId: 'capa-101',
    confluencePageId: '98341201',
    sopCode: 'SOP-ALM-04',
    sopTitle: 'Clinical Alarm Escalation & Silence Policy',
    baselineVersion: 7,
    baselineSha256: '4b81f2a90cd47a118e3b9c5f2d61e80b4f1a2c3d5e6f708192a3b4c5d6e7a091',
    latestVersion: 8,
    latestSha256: '9f3ad8114e22b0c7a5f981d4e62b30c18a7f5e4d3c2b1a0f9e8d7c6b5a4fe12c',
    driftStatus: 'DRIFT_DETECTED',
    lastCheckedAtUtc: '2026-12-18T14:20:00Z',
  },
  {
    id: 'sop-bat-11',
    capaId: 'capa-102',
    confluencePageId: '98341288',
    sopCode: 'SOP-BAT-11',
    sopTitle: 'Battery Thermal Verification & HIL Protocol',
    baselineVersion: 4,
    baselineSha256: '1c44e92b7d018f3a5c6e2b4d9f1a3c5e7b9d1f3a5c7e9b1d3f5a7c9e1b3db713',
    latestVersion: 4,
    latestSha256: '1c44e92b7d018f3a5c6e2b4d9f1a3c5e7b9d1f3a5c7e9b1d3f5a7c9e1b3db713',
    driftStatus: 'SYNCED',
    lastCheckedAtUtc: '2026-12-18T14:20:00Z',
  },
  {
    id: 'sop-dora-02',
    capaId: 'capa-204',
    confluencePageId: '98341355',
    sopCode: 'SOP-ICT-02',
    sopTitle: 'Emergency ICT Hotfix & AI Change Governance',
    baselineVersion: 3,
    baselineSha256: '6a21c84f9e03b2d5a7c9e1f3b5d7a9c1e3f5b7d9a1c3e5f7b9d1a3c5e7f91042',
    latestVersion: 3,
    latestSha256: '6a21c84f9e03b2d5a7c9e1f3b5d7a9c1e3f5b7d9a1c3e5f7b9d1a3c5e7f91042',
    driftStatus: 'SYNCED',
    lastCheckedAtUtc: '2026-12-18T14:20:00Z',
  },
];

const BASE_CLUSTERS: RecurrenceCluster[] = [
  {
    clusterKey: 'NC-CLUSTER-09',
    componentKey: 'ble-gatt-firmware',
    failureModeCode: 'BLE-PAIR-DROP',
    count30d: 4,
    count90d: 6,
    maxSeverity: 7,
    escalationRequired: true,
    escalationReason: '4 JSM complaints in 22 days on "ble-gatt-firmware" (threshold: ≥ 3 in 30d).',
    eventKeys: ['SUP-4501', 'SUP-4514', 'SUP-4522', 'SUP-4539'],
  },
];

const BASE_EVENTS: NonconformanceEvent[] = [
  {
    id: 'ev-1',
    eventKey: 'SUP-4401',
    sourceSystem: 'JSM',
    componentKey: 'infusion-alarm-ui',
    failureModeCode: 'ALM-SILENCE-90S',
    severity: 8,
    summary: 'Pump bedside alarm silenced unexpectedly during handoff.',
    linkedCapaId: 'capa-101',
    occurredAtUtc: '2026-11-30T19:14:00Z',
    isSandboxSeed: true,
  },
  {
    id: 'ev-2',
    eventKey: 'SUP-4418',
    sourceSystem: 'JSM',
    componentKey: 'infusion-alarm-ui',
    failureModeCode: 'ALM-SILENCE-90S',
    severity: 7,
    summary: 'Repeat silent alarm interval on unit ICU-4B.',
    linkedCapaId: 'capa-101',
    occurredAtUtc: '2026-12-01T06:42:00Z',
    isSandboxSeed: true,
  },
  {
    id: 'ev-3',
    eventKey: 'SUP-4501',
    sourceSystem: 'JSM',
    componentKey: 'ble-gatt-firmware',
    failureModeCode: 'BLE-PAIR-DROP',
    severity: 6,
    summary: 'BLE GATT pairing dropped after iOS background wake.',
    occurredAtUtc: '2026-11-28T11:20:00Z',
    isSandboxSeed: true,
  },
  {
    id: 'ev-4',
    eventKey: 'SUP-4514',
    sourceSystem: 'JSM',
    componentKey: 'ble-gatt-firmware',
    failureModeCode: 'BLE-PAIR-DROP',
    severity: 7,
    summary: 'Telemetry receiver disconnected during pump swap.',
    occurredAtUtc: '2026-12-04T15:08:00Z',
    isSandboxSeed: true,
  },
  {
    id: 'ev-5',
    eventKey: 'SUP-4522',
    sourceSystem: 'JSM',
    componentKey: 'ble-gatt-firmware',
    failureModeCode: 'BLE-PAIR-DROP',
    severity: 6,
    summary: 'Intermittent reconnect storm on ward 2 sensors.',
    occurredAtUtc: '2026-12-11T09:50:00Z',
    isSandboxSeed: true,
  },
  {
    id: 'ev-6',
    eventKey: 'SUP-4539',
    sourceSystem: 'JSM',
    componentKey: 'ble-gatt-firmware',
    failureModeCode: 'BLE-PAIR-DROP',
    severity: 7,
    summary: 'Pairing timeout exceeded 12s after firmware OTA.',
    occurredAtUtc: '2026-12-18T08:15:00Z',
    isSandboxSeed: true,
  },
];

async function buildSignedChain(
  capaId: string,
  events: Array<{
    eventType: LedgerEventType;
    actorAccountId: string;
    payload: Record<string, unknown>;
    recordedAtUtc: string;
  }>
): Promise<AuditLedgerEntry[]> {
  const entries: AuditLedgerEntry[] = [];
  let prev = GENESIS_PREV_HASH;
  for (let i = 0; i < events.length; i++) {
    const seq = i + 1;
    const ev = events[i];
    const entryHash = await sha256Hex(
      entryHashPreimage({
        prevEntryHash: prev,
        actorAccountId: ev.actorAccountId,
        capaId,
        eventType: ev.eventType,
        payload: ev.payload,
        recordedAtUtc: ev.recordedAtUtc,
        seq,
      })
    );
    entries.push({
      id: `${capaId}-seq-${seq}`,
      capaId,
      seq,
      eventType: ev.eventType,
      actorAccountId: ev.actorAccountId,
      payload: ev.payload,
      prevEntryHash: prev,
      entryHash,
      recordedAtUtc: ev.recordedAtUtc,
    });
    prev = entryHash;
  }
  return entries;
}

export function buildGateEvaluation(capaKey: string): GateEvaluationResult {
  if (capaKey === 'CAPA-101') {
    return {
      capaKey: 'CAPA-101',
      policyPackId: 'fda-qmsr-iso13485-capa',
      fromState: 'ROOT_CAUSE_ANALYSIS',
      toState: 'ACTION_PLAN',
      allowed: false,
      violations: [
        {
          code: 'RCA_SUPERFICIAL_HUMAN_ERROR',
          clause: 'ISO 13485 §8.5.2(c)',
          severity: 'BLOCK',
          message: 'Root-cause summary cites "operator dismissed alert" with Fault-Tree depth 1 and no systemic node.',
          remediation: 'Add a depth ≥ 2 systemic node (PROCESS, DESIGN, TOOLING, TEST_GAP, or SOP_GAP) linked to a Jira task.',
        },
        {
          code: 'SOP_DRIFT_DETECTED',
          clause: 'FDA QMSR / 21 CFR 820.40',
          severity: 'BLOCK',
          message: 'Confluence SOP-ALM-04 changed from v7 to v8; SHA-256 baseline does not match latest page content.',
          remediation: 'Review the updated SOP-ALM-04 diff and re-baseline the SHA-256 snapshot before transitioning.',
        },
        {
          code: 'SOD_VIOLATION_PART11',
          clause: '21 CFR Part 11 §11.10(g)',
          severity: 'BLOCK',
          message: 'QA approver accountId matches investigator accountId; independent sign-off is required.',
          remediation: 'Assign a distinct QA approver account before requesting transition approval.',
        },
      ],
      faultTreeDepth: 1,
      hasSystemicNode: false,
      hasCycle: false,
      sopDriftCount: 1,
      aiProvenanceVerified: true,
      sodSatisfied: false,
      voeElapsedDays: 0,
      evaluatedAtUtc: '2026-12-18T14:22:00Z',
    };
  }
  if (capaKey === 'CAPA-204') {
    return {
      capaKey: 'CAPA-204',
      policyPackId: 'eu-dora-iso27001-soc2-change',
      fromState: 'EFFECTIVENESS_VERIFICATION',
      toState: 'CLOSED',
      allowed: false,
      violations: [
        {
          code: 'AI_PROVENANCE_MISSING',
          clause: 'EU DORA Art. 9(4)(e) · ISO 27001 A.8.32',
          severity: 'BLOCK',
          message: 'AI-assisted emergency hotfix lacks a verified prompt-digest & test attestation record.',
          remediation: 'Submit an AI provenance attestation with passing test evidence via rovo:mcp or the CI bridge.',
        },
      ],
      faultTreeDepth: 2,
      hasSystemicNode: true,
      hasCycle: false,
      sopDriftCount: 0,
      aiProvenanceVerified: false,
      sodSatisfied: true,
      voeElapsedDays: 3,
      evaluatedAtUtc: '2026-12-18T10:05:00Z',
    };
  }
  return {
    capaKey: 'CAPA-102',
    policyPackId: 'iec-62304-samd-change',
    fromState: 'EFFECTIVENESS_VERIFICATION',
    toState: 'CLOSED',
    allowed: true,
    violations: [],
    faultTreeDepth: 2,
    hasSystemicNode: true,
    hasCycle: false,
    sopDriftCount: 0,
    aiProvenanceVerified: true,
    sodSatisfied: true,
    voeElapsedDays: 15,
    evaluatedAtUtc: '2026-12-17T16:40:00Z',
  };
}

let cachedLedgersPromise: Promise<Record<string, AuditLedgerEntry[]>> | null = null;

function getPreviewLedgers(): Promise<Record<string, AuditLedgerEntry[]>> {
  if (!cachedLedgersPromise) {
    cachedLedgersPromise = (async () => ({
      'capa-101': await buildSignedChain('capa-101', [
        {
          eventType: 'SANDBOX_SEEDED',
          actorAccountId: 'system:capalattice',
          payload: { capaKey: 'CAPA-101', policyPackId: 'fda-qmsr-iso13485-capa' },
          recordedAtUtc: '2026-12-01T09:12:00Z',
        },
        {
          eventType: 'SOP_BASELINE_PINNED',
          actorAccountId: 'acct-eng-lead',
          payload: { sopCode: 'SOP-ALM-04', version: 7 },
          recordedAtUtc: '2026-12-01T09:45:00Z',
        },
        {
          eventType: 'FMEA_UPDATED',
          actorAccountId: 'acct-eng-lead',
          payload: { phase: 'INITIAL', rpn: 336 },
          recordedAtUtc: '2026-12-01T10:30:00Z',
        },
        {
          eventType: 'SOP_DRIFT_FLAGGED',
          actorAccountId: 'system:capalattice',
          payload: { sopCode: 'SOP-ALM-04', baselineVersion: 7, latestVersion: 8 },
          recordedAtUtc: '2026-12-18T14:20:00Z',
        },
        {
          eventType: 'GATE_BLOCKED',
          actorAccountId: 'system:workflow-validator',
          payload: { fromState: 'ROOT_CAUSE_ANALYSIS', toState: 'ACTION_PLAN', violationCount: 3 },
          recordedAtUtc: '2026-12-18T14:22:00Z',
        },
      ]),
      'capa-102': await buildSignedChain('capa-102', [
        {
          eventType: 'CAPA_CREATED',
          actorAccountId: 'acct-systems-eng',
          payload: { capaKey: 'CAPA-102', safetyClass: 'CLASS_B' },
          recordedAtUtc: '2026-11-18T11:00:00Z',
        },
        {
          eventType: 'AI_PROVENANCE_ATTESTED',
          actorAccountId: 'acct-fw-dev',
          payload: { agentName: 'CodeAssist', testsPassed: true },
          recordedAtUtc: '2026-12-01T15:10:00Z',
        },
        {
          eventType: 'QA_ESIGN_APPROVED',
          actorAccountId: 'acct-qa-director',
          payload: { residualRpn: 56, sodSatisfied: true },
          recordedAtUtc: '2026-12-17T16:40:00Z',
        },
      ]),
      'capa-204': await buildSignedChain('capa-204', [
        {
          eventType: 'CAPA_CREATED',
          actorAccountId: 'acct-sre-oncall',
          payload: { capaKey: 'CAPA-204', safetyClass: 'DORA_CRITICAL' },
          recordedAtUtc: '2026-12-14T22:15:00Z',
        },
        {
          eventType: 'GATE_BLOCKED',
          actorAccountId: 'system:workflow-validator',
          payload: { code: 'AI_PROVENANCE_MISSING' },
          recordedAtUtc: '2026-12-18T10:05:00Z',
        },
      ]),
    }))();
  }
  return cachedLedgersPromise;
}

export async function getPreviewDashboardSummary(): Promise<DashboardSummary> {
  const ledgers = await getPreviewLedgers();
  const capa101 = BASE_CAPAS[0];
  return {
    isEmpty: false,
    projectKey: 'MED',
    discoveryMode: 'sandbox-seed',
    capas: BASE_CAPAS,
    recurrenceClusters: BASE_CLUSTERS,
    nonconformances: BASE_EVENTS,
    recentLedger: [...ledgers['capa-101']].reverse(),
    openViolationsCount: 4,
    driftedSopCount: 1,
    chainValid: true,
    fmeaMatrix: BASE_FMEA,
    policyPacks: POLICY_PACKS,
    selectedLattice: {
      capa: capa101,
      discoveryMode: 'sandbox-seed',
      nodes: [
        { id: 'n-sup-4401', type: 'JSM_COMPLAINT', key: 'SUP-4401', label: 'Alarm silence bug', status: 'ACTIVE' },
        { id: 'n-sup-4418', type: 'JSM_COMPLAINT', key: 'SUP-4418', label: 'Repeat silence event', status: 'ACTIVE' },
        { id: 'n-capa-101', type: 'CAPA', key: 'CAPA-101', label: 'RPN 336 · RCA', status: 'BLOCKED' },
        { id: 'n-ft-101', type: 'FAULT_TREE', key: 'FT-2 (Depth 1)', label: '"Human error" flag', status: 'BLOCKED' },
        { id: 'n-sop-04', type: 'CONFLUENCE_SOP', key: 'SOP-ALM-04', label: 'v7 → v8 SHA-256 drift', status: 'DRIFT_DETECTED' },
        { id: 'n-fix-219', type: 'JIRA_FIX', key: 'MED-219', label: 'Firmware alarm patch', status: 'PENDING_REVIEW' },
      ],
      edges: [
        { source: 'n-sup-4401', target: 'n-capa-101', label: 'intake' },
        { source: 'n-sup-4418', target: 'n-capa-101', label: 'recurrence' },
        { source: 'n-capa-101', target: 'n-ft-101', label: 'blocked', alert: true },
        { source: 'n-capa-101', target: 'n-sop-04', label: 'drift', alert: true },
        { source: 'n-capa-101', target: 'n-fix-219', label: 'fix' },
      ],
    },
  };
}

export async function getPreviewCapaDetail(capaKey = 'CAPA-101'): Promise<CapaDetail> {
  const capa = BASE_CAPAS.find((c) => c.capaKey === capaKey || c.jiraIssueKey === capaKey) ?? BASE_CAPAS[0];
  const ledgers = await getPreviewLedgers();
  const auditLedger = ledgers[capa.id] ?? [];
  const headHash = auditLedger[auditLedger.length - 1]?.entryHash ?? GENESIS_PREV_HASH;
  return {
    capa,
    faultTree: BASE_FAULT_TREES[capa.id] ?? [],
    fmeaAssessments: BASE_FMEA.filter((f) => f.capaId === capa.id),
    sopSnapshots: BASE_SOPS.filter((s) => s.capaId === capa.id),
    aiProvenance:
      capa.id === 'capa-102'
        ? [
            {
              id: 'ai-102-1',
              capaId: 'capa-102',
              jiraIssueKey: 'MED-145',
              agentName: 'Rovo Dev MCP',
              modelId: 'gemini-2.5-pro',
              promptDigestSha256: 'd72c9f1a8e3b5c4d2f6a8b0c1e3d5f7a9b1c3e5d7f9a1b3c5e7d9f1a3b5c88ef',
              filesTouched: ['firmware/battery/adc_lut.c', 'tests/hil/cold_chamber_test.py'],
              testsPassed: true,
              summary: 'Generated temperature-compensated ADC lookup table and cold-chamber HIL regression test.',
              submitterAccountId: 'acct-fw-dev',
              humanReviewerAccountId: 'acct-qa-director',
              attestedAtUtc: '2026-12-01T15:10:00Z',
            },
          ]
        : [],
    gateEvaluation: buildGateEvaluation(capa.capaKey),
    auditLedger,
    integrity: {
      capaKey: capa.capaKey,
      entryCount: auditLedger.length,
      chainValid: true,
      genesisHash: GENESIS_PREV_HASH,
      headHash,
      verifiedAtUtc: new Date().toISOString(),
    },
    discoveryMode: 'sandbox-seed',
  };
}

export async function getPreviewEvidencePacket(capaKey = 'CAPA-101'): Promise<EvidencePacket> {
  const detail = await getPreviewCapaDetail(capaKey);
  return {
    schemaVersion: '1.0.0',
    exportedAtUtc: new Date().toISOString(),
    capa: detail.capa,
    policyPackId: detail.capa.policyPackId,
    faultTree: detail.faultTree,
    fmeaAssessments: detail.fmeaAssessments,
    sopSnapshots: detail.sopSnapshots,
    aiProvenance: detail.aiProvenance,
    latestGateEvaluation: detail.gateEvaluation,
    auditLedger: detail.auditLedger,
    integrity: detail.integrity,
  };
}

export function getPreviewConfluenceSopStatus(): ConfluenceSopStatus {
  const sop = BASE_SOPS[0];
  return {
    confluencePageId: sop.confluencePageId,
    sopCode: sop.sopCode,
    sopTitle: sop.sopTitle,
    baselineVersion: sop.baselineVersion,
    baselineSha256: sop.baselineSha256,
    latestVersion: sop.latestVersion,
    latestSha256: sop.latestSha256,
    driftStatus: sop.driftStatus,
    lastCheckedAtUtc: sop.lastCheckedAtUtc,
    linkedCapas: [
      {
        capaKey: 'CAPA-101',
        title: 'Infusion Pump Alarm Silence Timeout Bug',
        fsmState: 'ROOT_CAUSE_ANALYSIS',
        policyPackId: 'fda-qmsr-iso13485-capa',
        blockedByDrift: true,
        jiraIssueKey: 'MED-101',
      },
      {
        capaKey: 'CAPA-102',
        title: 'Battery Telemetry Threshold Drift (v4.1)',
        fsmState: 'CLOSED',
        policyPackId: 'iec-62304-samd-change',
        blockedByDrift: false,
        jiraIssueKey: 'MED-102',
      },
    ],
  };
}

export function getPreviewValidatorDefaults(): ValidatorConfig {
  return {
    policyPackId: 'fda-qmsr-iso13485-capa',
    targetState: 'ACTION_PLAN',
    maxResidualRpn: 120,
    blockHumanErrorRca: true,
    blockSopDrift: true,
    requireAiProvenance: true,
    minFaultTreeDepth: 2,
  };
}
