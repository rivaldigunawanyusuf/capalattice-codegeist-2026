/**
 * Mirrored domain & RPC contracts for @capalattice/ui.
 * Kept self-contained so UI builds do not race parallel workspace builds.
 */

export type CapaFsmState =
  | 'INITIATED'
  | 'CONTAINMENT'
  | 'ROOT_CAUSE_ANALYSIS'
  | 'ACTION_PLAN'
  | 'IMPLEMENTATION'
  | 'EFFECTIVENESS_VERIFICATION'
  | 'CLOSED';

export type SafetyClass = 'CLASS_A' | 'CLASS_B' | 'CLASS_C' | 'ASIL_B' | 'ASIL_D' | 'DORA_CRITICAL';

export type PolicyPackId =
  | 'fda-qmsr-iso13485-capa'
  | 'iec-62304-samd-change'
  | 'eu-dora-iso27001-soc2-change';

export type RiskBand = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type FaultTreeCategory =
  | 'SYMPTOM'
  | 'HUMAN_FACTOR'
  | 'PROCESS'
  | 'DESIGN'
  | 'TOOLING'
  | 'TEST_GAP'
  | 'SOP_GAP';

export type SopDriftStatus = 'SYNCED' | 'DRIFT_DETECTED' | 'UNVERIFIED';

export type DiscoveryMode = 'teamwork-graph' | 'rest-sql-fallback' | 'sandbox-seed';

export type ViolationSeverity = 'BLOCK' | 'WARN';

export type LedgerEventType =
  | 'CAPA_CREATED'
  | 'STATE_TRANSITION'
  | 'GATE_BLOCKED'
  | 'FMEA_UPDATED'
  | 'FAULT_TREE_UPDATED'
  | 'SOP_BASELINE_PINNED'
  | 'SOP_DRIFT_FLAGGED'
  | 'AI_PROVENANCE_ATTESTED'
  | 'QA_ESIGN_APPROVED'
  | 'RECURRENCE_ESCALATED'
  | 'SANDBOX_SEEDED';

export interface CapaRecord {
  id: string;
  capaKey: string;
  jiraIssueId?: string;
  jiraIssueKey?: string;
  projectKey: string;
  title: string;
  componentKey: string;
  policyPackId: PolicyPackId;
  safetyClass: SafetyClass;
  fsmState: CapaFsmState;
  rootCauseSummary?: string;
  containmentSummary?: string;
  voeCriteria?: string;
  voeMinWindowDays: number;
  voeStartedAtUtc?: string;
  investigatorAccountId: string;
  implementerAccountId?: string;
  qaApproverAccountId?: string;
  initialRpn: number;
  residualRpn?: number;
  aiAssisted: boolean;
  expeditedOverrideNote?: string;
  isSandboxSeed: boolean;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface FaultTreeNode {
  id: string;
  capaId: string;
  parentNodeId?: string;
  nodeCode: string;
  nodeCategory: FaultTreeCategory;
  label: string;
  isActionable: boolean;
  linkedTaskKey?: string;
  createdAtUtc: string;
}

export interface FmeaAssessment {
  id: string;
  capaId: string;
  phase: 'INITIAL' | 'RESIDUAL';
  failureModeCode: string;
  severity: number;
  occurrence: number;
  detectability: number;
  rpn: number;
  riskBand: RiskBand;
  rationale?: string;
  assessedBy: string;
  assessedAtUtc: string;
}

export interface NonconformanceEvent {
  id: string;
  eventKey: string;
  sourceSystem: 'JSM' | 'JIRA' | 'CI_CD' | 'SANDBOX';
  componentKey: string;
  failureModeCode: string;
  severity: number;
  summary: string;
  linkedCapaId?: string;
  occurredAtUtc: string;
  isSandboxSeed: boolean;
}

export interface RecurrenceCluster {
  clusterKey: string;
  componentKey: string;
  failureModeCode: string;
  count30d: number;
  count90d: number;
  maxSeverity: number;
  escalationRequired: boolean;
  escalationReason: string;
  eventKeys: string[];
}

export interface SopSnapshot {
  id: string;
  capaId: string;
  confluencePageId: string;
  sopCode: string;
  sopTitle: string;
  baselineVersion: number;
  baselineSha256: string;
  latestVersion: number;
  latestSha256: string;
  driftStatus: SopDriftStatus;
  lastCheckedAtUtc: string;
}

export interface AiProvenanceAttestation {
  id: string;
  capaId: string;
  jiraIssueKey?: string;
  agentName: string;
  modelId: string;
  promptDigestSha256: string;
  filesTouched: string[];
  testsPassed: boolean;
  summary: string;
  submitterAccountId: string;
  humanReviewerAccountId?: string;
  attestedAtUtc: string;
}

export interface PolicyViolation {
  code: string;
  clause: string;
  severity: ViolationSeverity;
  message: string;
  remediation: string;
}

export interface GateEvaluationResult {
  capaKey: string;
  policyPackId: PolicyPackId;
  fromState: CapaFsmState;
  toState: CapaFsmState;
  allowed: boolean;
  violations: PolicyViolation[];
  faultTreeDepth: number;
  hasSystemicNode: boolean;
  hasCycle: boolean;
  sopDriftCount: number;
  aiProvenanceVerified: boolean;
  sodSatisfied: boolean;
  voeElapsedDays: number;
  evaluatedAtUtc: string;
}

export interface AuditLedgerEntry {
  id: string;
  capaId: string;
  seq: number;
  eventType: LedgerEventType;
  actorAccountId: string;
  payload: Record<string, unknown>;
  prevEntryHash: string;
  entryHash: string;
  recordedAtUtc: string;
}

export interface ChainVerificationReport {
  capaKey: string;
  entryCount: number;
  chainValid: boolean;
  genesisHash: string;
  headHash: string;
  brokenAtSeq?: number;
  verifiedAtUtc: string;
}

export interface EvidencePacket {
  schemaVersion: '1.0.0';
  exportedAtUtc: string;
  capa: CapaRecord;
  policyPackId: PolicyPackId;
  faultTree: FaultTreeNode[];
  fmeaAssessments: FmeaAssessment[];
  sopSnapshots: SopSnapshot[];
  aiProvenance: AiProvenanceAttestation[];
  latestGateEvaluation: GateEvaluationResult;
  auditLedger: AuditLedgerEntry[];
  integrity: ChainVerificationReport;
}

export interface EvidenceLatticeNode {
  id: string;
  type: string;
  key: string;
  label: string;
  status: string;
}

export interface EvidenceLatticeEdge {
  source: string;
  target: string;
  label: string;
  alert?: boolean;
}

export interface EvidenceLatticeResponse {
  capa: CapaRecord;
  discoveryMode: DiscoveryMode;
  nodes: EvidenceLatticeNode[];
  edges: EvidenceLatticeEdge[];
}

export interface DashboardSummary {
  isEmpty: boolean;
  projectKey?: string;
  discoveryMode: DiscoveryMode;
  capas: CapaRecord[];
  recurrenceClusters: RecurrenceCluster[];
  nonconformances: NonconformanceEvent[];
  recentLedger: AuditLedgerEntry[];
  openViolationsCount: number;
  driftedSopCount: number;
  chainValid: boolean;
  selectedLattice?: EvidenceLatticeResponse;
  fmeaMatrix: FmeaAssessment[];
  policyPacks: PolicyPackDescriptor[];
}

export interface PolicyPackDescriptor {
  id: PolicyPackId;
  name: string;
  standards: string;
  summary: string;
  defaultMaxResidualRpn: number;
  minFaultTreeDepth: number;
}

export interface CapaDetail {
  capa: CapaRecord;
  faultTree: FaultTreeNode[];
  fmeaAssessments: FmeaAssessment[];
  sopSnapshots: SopSnapshot[];
  aiProvenance: AiProvenanceAttestation[];
  gateEvaluation: GateEvaluationResult;
  auditLedger: AuditLedgerEntry[];
  integrity: ChainVerificationReport;
  discoveryMode: DiscoveryMode;
}

export interface ValidatorConfig {
  policyPackId: PolicyPackId;
  targetState: CapaFsmState;
  maxResidualRpn: number;
  blockHumanErrorRca: boolean;
  blockSopDrift: boolean;
  requireAiProvenance: boolean;
  minFaultTreeDepth: number;
}

export interface ConfluenceSopStatus {
  confluencePageId: string;
  sopCode: string;
  sopTitle: string;
  baselineVersion: number;
  baselineSha256: string;
  latestVersion: number;
  latestSha256: string;
  driftStatus: SopDriftStatus;
  lastCheckedAtUtc: string;
  linkedCapas: Array<{
    capaKey: string;
    title: string;
    fsmState: CapaFsmState;
    policyPackId: PolicyPackId;
    blockedByDrift: boolean;
    jiraIssueKey?: string;
  }>;
}

export interface SeedSandboxResult {
  seeded: boolean;
  capasCreated: number;
  eventsCreated: number;
  ledgerEntriesCreated: number;
  liveArtifactsCreated?: number;
  message: string;
}

export const FSM_STATE_ORDER: readonly CapaFsmState[] = [
  'INITIATED',
  'CONTAINMENT',
  'ROOT_CAUSE_ANALYSIS',
  'ACTION_PLAN',
  'IMPLEMENTATION',
  'EFFECTIVENESS_VERIFICATION',
  'CLOSED',
];

export const ALLOWED_FSM_TRANSITIONS: Record<CapaFsmState, CapaFsmState[]> = {
  INITIATED: ['CONTAINMENT'],
  CONTAINMENT: ['ROOT_CAUSE_ANALYSIS'],
  ROOT_CAUSE_ANALYSIS: ['ACTION_PLAN'],
  ACTION_PLAN: ['IMPLEMENTATION', 'ROOT_CAUSE_ANALYSIS'],
  IMPLEMENTATION: ['EFFECTIVENESS_VERIFICATION', 'ACTION_PLAN'],
  EFFECTIVENESS_VERIFICATION: ['CLOSED', 'ACTION_PLAN'],
  CLOSED: [],
};

export const GENESIS_PREV_HASH = '0'.repeat(64);
