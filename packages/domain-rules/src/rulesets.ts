/**
 * Embedded regulatory policy packs and FMEA/recurrence thresholds.
 * Kept 1:1 with packages/domain-rules/rulesets/*.json with zero Node.js I/O
 * so browser Custom UI bundles can evaluate rules synchronously.
 */

import type { FaultTreeCategory, PolicyPackId, RiskBand } from './contracts.js';

export type SodActorField =
  | 'investigatorAccountId'
  | 'implementerAccountId'
  | 'qaApproverAccountId';

export interface PolicyPackRules {
  minFaultTreeDepth: number;
  requireSystemicNodeCategories: FaultTreeCategory[];
  bannedSuperficialRcaPhrases: string[];
  requireCycleFreeFaultTree: boolean;
  requireSegregationOfDuties: boolean;
  sodDisallowedSameActorPairs: Array<[SodActorField, SodActorField]>;
  blockOnSopDrift: boolean;
  requireAiProvenanceWhenAiAssisted: boolean;
  requireAiTestsPassed: boolean;
  minVoeWindowDays: number;
  residualRpnMaxWithoutRiskAcceptance: number;
  requireResidualRpnReduction: boolean;
  requireZeroUnlinkedRecurrenceDuringVoe: boolean;
}

export interface PolicyPackClauses {
  RCA_SUPERFICIAL_HUMAN_ERROR: string;
  FAULT_TREE_CYCLE_DETECTED: string;
  FAULT_TREE_DEPTH_TOO_SHALLOW: string;
  SOP_DRIFT_DETECTED: string;
  AI_PROVENANCE_MISSING: string;
  SOD_VIOLATION_PART11: string;
  VOE_WINDOW_ACTIVE: string;
  RESIDUAL_RPN_EXCEEDS_CEILING: string;
}

export interface PolicyPack {
  policyPackId: PolicyPackId;
  version: string;
  name: string;
  effectiveDate: string;
  industry: string;
  rules: PolicyPackRules;
  clauses: PolicyPackClauses;
}

export interface RiskBandRange {
  min: number;
  max: number;
}

export interface RecurrenceEscalationThresholds {
  window30dMinCount: number;
  window90dMinCount: number;
  singleEventCriticalSeverityThreshold: number;
}

export interface FmeaRecurrenceThresholds {
  rulesetId: string;
  version: string;
  formula: string;
  riskBands: Record<RiskBand, RiskBandRange>;
  recurrenceEscalation: RecurrenceEscalationThresholds;
}

export const POLICY_PACKS: Record<PolicyPackId, PolicyPack> = {
  'fda-qmsr-iso13485-capa': {
    policyPackId: 'fda-qmsr-iso13485-capa',
    version: '1.0.0',
    name: 'FDA QMSR (21 CFR Part 820) & ISO 13485:2016 CAPA',
    effectiveDate: '2026-02-02',
    industry: 'MedTech / Life Sciences',
    rules: {
      minFaultTreeDepth: 2,
      requireSystemicNodeCategories: ['PROCESS', 'DESIGN', 'TOOLING', 'TEST_GAP', 'SOP_GAP'],
      bannedSuperficialRcaPhrases: [
        'human error',
        'operator error',
        'user error',
        'operator dismissed',
        'retrain operator',
        'retrained staff',
        'be more careful',
        'isolated incident',
      ],
      requireCycleFreeFaultTree: true,
      requireSegregationOfDuties: true,
      sodDisallowedSameActorPairs: [
        ['investigatorAccountId', 'qaApproverAccountId'],
        ['implementerAccountId', 'qaApproverAccountId'],
      ],
      blockOnSopDrift: true,
      requireAiProvenanceWhenAiAssisted: true,
      requireAiTestsPassed: true,
      minVoeWindowDays: 30,
      residualRpnMaxWithoutRiskAcceptance: 120,
      requireResidualRpnReduction: true,
      requireZeroUnlinkedRecurrenceDuringVoe: true,
    },
    clauses: {
      RCA_SUPERFICIAL_HUMAN_ERROR: 'ISO 13485:2016 §8.5.2(c) / 21 CFR §820.100(a)(2)',
      FAULT_TREE_CYCLE_DETECTED: 'ISO 13485:2016 §8.5.2(c)',
      FAULT_TREE_DEPTH_TOO_SHALLOW: 'ISO 13485:2016 §8.5.2(c)',
      SOP_DRIFT_DETECTED: 'ISO 13485:2016 §4.2.4 & §8.5.2(d)',
      AI_PROVENANCE_MISSING: 'IEC 62304 §5.5 / FDA Computer Software Assurance (CSA)',
      SOD_VIOLATION_PART11: '21 CFR Part 11 §11.10(g) / ISO 13485 §8.5.2(e)',
      VOE_WINDOW_ACTIVE: 'ISO 13485:2016 §8.5.2(f) / 21 CFR §820.100(a)(4)',
      RESIDUAL_RPN_EXCEEDS_CEILING: 'ISO 14971:2019 §7.4',
    },
  },
  'iec-62304-samd-change': {
    policyPackId: 'iec-62304-samd-change',
    version: '1.0.0',
    name: 'IEC 62304 Medical Device Software (SaMD/SiMD) Change Control',
    effectiveDate: '2026-02-02',
    industry: 'Medical Device Software / Diagnostics',
    rules: {
      minFaultTreeDepth: 2,
      requireSystemicNodeCategories: ['DESIGN', 'TEST_GAP', 'PROCESS', 'TOOLING'],
      bannedSuperficialRcaPhrases: [
        'human error',
        'developer oversight',
        'typo',
        'fixed in patch',
        'retrain developer',
      ],
      requireCycleFreeFaultTree: true,
      requireSegregationOfDuties: true,
      sodDisallowedSameActorPairs: [
        ['investigatorAccountId', 'qaApproverAccountId'],
        ['implementerAccountId', 'qaApproverAccountId'],
      ],
      blockOnSopDrift: true,
      requireAiProvenanceWhenAiAssisted: true,
      requireAiTestsPassed: true,
      minVoeWindowDays: 14,
      residualRpnMaxWithoutRiskAcceptance: 100,
      requireResidualRpnReduction: true,
      requireZeroUnlinkedRecurrenceDuringVoe: true,
    },
    clauses: {
      RCA_SUPERFICIAL_HUMAN_ERROR: 'IEC 62304 Clause 9.3–9.5',
      FAULT_TREE_CYCLE_DETECTED: 'IEC 62304 Clause 9.4',
      FAULT_TREE_DEPTH_TOO_SHALLOW: 'IEC 62304 Clause 9.4',
      SOP_DRIFT_DETECTED: 'IEC 62304 Clause 8.2 Configuration & Documentation',
      AI_PROVENANCE_MISSING: 'IEC 62304 Clause 5.5–5.7 Verification & Traceability',
      SOD_VIOLATION_PART11: 'IEC 62304 Clause 5.5.4 Independent Review (Class B/C)',
      VOE_WINDOW_ACTIVE: 'IEC 62304 Clause 6.2 Software Maintenance',
      RESIDUAL_RPN_EXCEEDS_CEILING: 'ISO 14971:2019 §7.4',
    },
  },
  'eu-dora-iso27001-soc2-change': {
    policyPackId: 'eu-dora-iso27001-soc2-change',
    version: '1.0.0',
    name: 'EU DORA Art. 9(4)(e) / ISO 27001:2022 A.8.32 / SOC 2 CC8.1',
    effectiveDate: '2025-01-17',
    industry: 'FinTech / Banking / Regulated Enterprise SaaS',
    rules: {
      minFaultTreeDepth: 2,
      requireSystemicNodeCategories: ['PROCESS', 'DESIGN', 'TOOLING', 'TEST_GAP', 'SOP_GAP'],
      bannedSuperficialRcaPhrases: [
        'human error',
        'fat finger',
        'accidental deploy',
        'hotfix applied',
        'retrain engineer',
      ],
      requireCycleFreeFaultTree: true,
      requireSegregationOfDuties: true,
      sodDisallowedSameActorPairs: [
        ['investigatorAccountId', 'qaApproverAccountId'],
        ['implementerAccountId', 'qaApproverAccountId'],
      ],
      blockOnSopDrift: true,
      requireAiProvenanceWhenAiAssisted: true,
      requireAiTestsPassed: true,
      minVoeWindowDays: 7,
      residualRpnMaxWithoutRiskAcceptance: 150,
      requireResidualRpnReduction: true,
      requireZeroUnlinkedRecurrenceDuringVoe: true,
    },
    clauses: {
      RCA_SUPERFICIAL_HUMAN_ERROR: 'EU DORA Art. 19 / ISO 27001 A.5.27',
      FAULT_TREE_CYCLE_DETECTED: 'EU DORA Art. 19 Post-Incident Analysis',
      FAULT_TREE_DEPTH_TOO_SHALLOW: 'EU DORA Art. 19 / SOC 2 CC7.5',
      SOP_DRIFT_DETECTED: 'ISO 27001:2022 A.8.32 / EU DORA Art. 9(4)(e)',
      AI_PROVENANCE_MISSING: 'EU DORA Art. 9(4)(e) Testing & Verification / SOC 2 CC8.1',
      SOD_VIOLATION_PART11: 'ISO 27001:2022 A.5.3 / SOC 2 CC8.1 Authorization',
      VOE_WINDOW_ACTIVE: 'EU DORA Art. 10–11 Post-Change Monitoring',
      RESIDUAL_RPN_EXCEEDS_CEILING: 'EU DORA Art. 9 Risk Tolerance',
    },
  },
};

export const FMEA_RECURRENCE_THRESHOLDS: FmeaRecurrenceThresholds = {
  rulesetId: 'fmea-recurrence-thresholds',
  version: '1.0.0',
  formula: 'RPN = severity * occurrence * detectability (integer 1..10 each; range 1..1000)',
  riskBands: {
    LOW: { min: 1, max: 59 },
    MEDIUM: { min: 60, max: 119 },
    HIGH: { min: 120, max: 199 },
    CRITICAL: { min: 200, max: 1000 },
  },
  recurrenceEscalation: {
    window30dMinCount: 3,
    window90dMinCount: 5,
    singleEventCriticalSeverityThreshold: 9,
  },
};

export function getPolicyPack(id: PolicyPackId): PolicyPack {
  const pack = POLICY_PACKS[id];
  if (!pack) {
    throw new Error(`Unknown policy pack ID: ${String(id)}`);
  }
  return pack;
}
