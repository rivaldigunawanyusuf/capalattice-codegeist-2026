import type {
  CapaFsmState,
  FaultTreeCategory,
  PolicyPackId,
  RiskBand,
} from '../types/contracts';

export function shortHash(hash: string | undefined, lead = 8, tail = 6): string {
  if (!hash) return '-';
  if (hash.length <= lead + tail + 1) return hash;
  return `${hash.slice(0, lead)}…${hash.slice(-tail)}`;
}

export function formatUtcDate(iso: string | undefined): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export function computeRiskBand(rpn: number): RiskBand {
  if (rpn >= 250) return 'CRITICAL';
  if (rpn >= 150) return 'HIGH';
  if (rpn >= 75) return 'MEDIUM';
  return 'LOW';
}

export const FSM_LABELS: Record<CapaFsmState, string> = {
  INITIATED: 'Initiated',
  CONTAINMENT: 'Containment',
  ROOT_CAUSE_ANALYSIS: 'RCA',
  ACTION_PLAN: 'Action Plan',
  IMPLEMENTATION: 'Implement',
  EFFECTIVENESS_VERIFICATION: 'VoE',
  CLOSED: 'Closed',
};

export const FSM_FULL_LABELS: Record<CapaFsmState, string> = {
  INITIATED: 'Initiated',
  CONTAINMENT: 'Containment',
  ROOT_CAUSE_ANALYSIS: 'Root Cause Analysis',
  ACTION_PLAN: 'Action Plan',
  IMPLEMENTATION: 'Implementation',
  EFFECTIVENESS_VERIFICATION: 'Verification of Effectiveness',
  CLOSED: 'Closed (QA Signed)',
};

export const POLICY_PACK_LABELS: Record<PolicyPackId, string> = {
  'fda-qmsr-iso13485-capa': 'FDA QMSR / ISO 13485',
  'iec-62304-samd-change': 'IEC 62304 SaMD',
  'eu-dora-iso27001-soc2-change': 'EU DORA / ISO 27001 / SOC 2',
};

export const FAULT_TREE_CATEGORY_LABELS: Record<FaultTreeCategory, string> = {
  SYMPTOM: 'Symptom',
  HUMAN_FACTOR: 'Human Error',
  PROCESS: 'Process',
  DESIGN: 'Design',
  TOOLING: 'Tooling',
  TEST_GAP: 'Test Gap',
  SOP_GAP: 'SOP Gap',
};

export const SYSTEMIC_CATEGORIES: ReadonlySet<FaultTreeCategory> = new Set([
  'PROCESS',
  'DESIGN',
  'TOOLING',
  'TEST_GAP',
  'SOP_GAP',
]);

export function riskBandAppearance(band: RiskBand): 'removed' | 'moved' | 'inprogress' | 'success' {
  switch (band) {
    case 'CRITICAL':
      return 'removed';
    case 'HIGH':
      return 'moved';
    case 'MEDIUM':
      return 'inprogress';
    case 'LOW':
      return 'success';
  }
}

export function downloadJsonFile(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
