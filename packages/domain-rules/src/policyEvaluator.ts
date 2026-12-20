/**
 * Pure deterministic CAPA compliance gate evaluator (zero LLM calls).
 * Evaluates Fault-Tree DAG, anti-superficial RCA, SOP drift, AI provenance,
 * 21 CFR Part 11 segregation of duties, VoE windows, residual RPN ceilings,
 * and optional unlinked recurrence checks against the active policy pack.
 */

import type {
  AiProvenanceAttestation,
  CapaFsmState,
  CapaRecord,
  FaultTreeNode,
  FmeaAssessment,
  GateEvaluationResult,
  NonconformanceEvent,
  PolicyViolation,
  SopSnapshot,
} from './contracts.js';
import { classifySopDrift } from './drift.js';
import { validateFaultTree } from './faultTree.js';
import { isTransitionAllowed } from './fsm.js';
import { getPolicyPack } from './rulesets.js';

const MS_PER_DAY = 86_400_000;

export interface GateEvaluationInput {
  capa: CapaRecord;
  toState: CapaFsmState;
  faultTreeNodes: FaultTreeNode[];
  fmeaAssessments?: FmeaAssessment[];
  sopSnapshots: SopSnapshot[];
  aiProvenance: AiProvenanceAttestation[];
  recurrenceEvents?: NonconformanceEvent[];
  actorAccountId?: string;
  evaluatedAtUtc?: string;
  enforceStrictTransitionMatrix?: boolean;
}

function resolveResidualRpn(
  capa: CapaRecord,
  fmeaAssessments?: FmeaAssessment[],
): number | undefined {
  if (typeof capa.residualRpn === 'number') {
    return capa.residualRpn;
  }
  if (!fmeaAssessments || fmeaAssessments.length === 0) {
    return undefined;
  }
  const residualEntries = fmeaAssessments
    .filter((entry) => entry.phase === 'RESIDUAL')
    .sort((a, b) => Date.parse(b.assessedAtUtc) - Date.parse(a.assessedAtUtc));
  return residualEntries[0]?.rpn;
}

function hasText(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function evaluateCapaGate(input: GateEvaluationInput): GateEvaluationResult {
  const {
    capa,
    toState,
    faultTreeNodes,
    fmeaAssessments,
    sopSnapshots,
    aiProvenance,
    recurrenceEvents,
    actorAccountId,
    evaluatedAtUtc = new Date().toISOString(),
    enforceStrictTransitionMatrix = false,
  } = input;

  const pack = getPolicyPack(capa.policyPackId);
  const violations: PolicyViolation[] = [];

  if (enforceStrictTransitionMatrix && !isTransitionAllowed(capa.fsmState, toState)) {
    violations.push({
      code: 'INVALID_FSM_TRANSITION',
      clause: pack.clauses.FAULT_TREE_DEPTH_TOO_SHALLOW,
      severity: 'BLOCK',
      message: `Transition from ${capa.fsmState} to ${toState} is not permitted by the CAPA lifecycle matrix.`,
      remediation: `Advance ${capa.capaKey} through the required intermediate lifecycle states.`,
    });
  }

  // 1. Fault-Tree DAG and anti-superficial RCA validation
  const ftResult = validateFaultTree(faultTreeNodes, pack, capa.rootCauseSummary);

  if (pack.rules.requireCycleFreeFaultTree && ftResult.hasCycle) {
    violations.push({
      code: 'FAULT_TREE_CYCLE_DETECTED',
      clause: pack.clauses.FAULT_TREE_CYCLE_DETECTED,
      severity: 'BLOCK',
      message: `Circular causal dependency detected in fault tree (${ftResult.cycleNodeIds.join(', ')}).`,
      remediation: 'Remove cyclic parent-child references so the fault tree forms a strict DAG.',
    });
  }

  if (ftResult.orphanNodeIds.length > 0) {
    violations.push({
      code: 'FAULT_TREE_ORPHAN_NODE',
      clause: pack.clauses.FAULT_TREE_DEPTH_TOO_SHALLOW,
      severity: 'BLOCK',
      message: `Fault tree contains orphan nodes referencing missing parents (${ftResult.orphanNodeIds.join(', ')}).`,
      remediation: 'Reconnect orphan nodes to valid parent nodes or remove invalid parent references.',
    });
  }

  if (ftResult.isSuperficialRca) {
    violations.push({
      code: 'RCA_SUPERFICIAL_HUMAN_ERROR',
      clause: pack.clauses.RCA_SUPERFICIAL_HUMAN_ERROR,
      severity: 'BLOCK',
      message: `Root-cause summary contains superficial phrase "${ftResult.superficialPhraseMatched}" without a deep systemic fault tree.`,
      remediation: `Replace operator-blame phrasing with systemic root-cause evidence (${pack.rules.requireSystemicNodeCategories.join(', ')}) at depth >= ${pack.rules.minFaultTreeDepth}.`,
    });
  }

  if (ftResult.causalDepth < pack.rules.minFaultTreeDepth || !ftResult.hasSystemicNode) {
    const reasons: string[] = [];
    if (ftResult.causalDepth < pack.rules.minFaultTreeDepth) {
      reasons.push(`causal depth is ${ftResult.causalDepth} (minimum ${pack.rules.minFaultTreeDepth})`);
    }
    if (!ftResult.hasSystemicNode) {
      reasons.push(
        `no systemic category present (requires one of ${pack.rules.requireSystemicNodeCategories.join(', ')})`,
      );
    }
    violations.push({
      code: 'FAULT_TREE_DEPTH_TOO_SHALLOW',
      clause: pack.clauses.FAULT_TREE_DEPTH_TOO_SHALLOW,
      severity: 'BLOCK',
      message: `Fault tree fails depth/systemic verification: ${reasons.join('; ')}.`,
      remediation: `Extend the fault tree to causal depth >= ${pack.rules.minFaultTreeDepth} with at least one systemic node.`,
    });
  }

  // 2. Confluence SOP drift check
  let sopDriftCount = 0;
  for (const snapshot of sopSnapshots) {
    const computedStatus = classifySopDrift(snapshot.baselineSha256, snapshot.latestSha256);
    if (computedStatus === 'DRIFT_DETECTED' || snapshot.driftStatus === 'DRIFT_DETECTED') {
      sopDriftCount += 1;
    }
  }

  if (pack.rules.blockOnSopDrift && sopDriftCount > 0) {
    violations.push({
      code: 'SOP_DRIFT_DETECTED',
      clause: pack.clauses.SOP_DRIFT_DETECTED,
      severity: 'BLOCK',
      message: `Detected ${sopDriftCount} SOP snapshot(s) with unreviewed content drift since baseline pinning.`,
      remediation: 'Review and re-pin updated Confluence SOP versions before advancing the CAPA gate.',
    });
  }

  // 3. AI-assisted code provenance check
  let aiProvenanceVerified = true;
  if (capa.aiAssisted && pack.rules.requireAiProvenanceWhenAiAssisted) {
    const hasAttestation = aiProvenance.length > 0;
    const hasPassingTests = aiProvenance.some((attestation) => attestation.testsPassed === true);
    aiProvenanceVerified = pack.rules.requireAiTestsPassed
      ? hasAttestation && hasPassingTests
      : hasAttestation;

    if (!aiProvenanceVerified) {
      const reason = !hasAttestation
        ? 'CAPA is flagged aiAssisted=true but has zero AI provenance attestations.'
        : 'AI provenance attestation(s) exist, but none confirm passing verification tests.';
      violations.push({
        code: 'AI_PROVENANCE_MISSING',
        clause: pack.clauses.AI_PROVENANCE_MISSING,
        severity: 'BLOCK',
        message: reason,
        remediation: 'Attach an AI provenance attestation with prompt digest SHA-256 and testsPassed=true.',
      });
    }
  }

  // 4. Segregation of Duties (21 CFR Part 11 / IEC 62304 / ISO 27001)
  let sodSatisfied = true;
  const sodDetails: string[] = [];

  if (pack.rules.requireSegregationOfDuties) {
    for (const [fieldA, fieldB] of pack.rules.sodDisallowedSameActorPairs) {
      const actorA = capa[fieldA];
      const actorB = capa[fieldB];
      if (hasText(actorA) && hasText(actorB) && actorA.trim() === actorB.trim()) {
        sodSatisfied = false;
        sodDetails.push(`${fieldA} and ${fieldB} share actor ${actorA}`);
      }
    }

    if (toState === 'CLOSED' && hasText(actorAccountId)) {
      const actor = actorAccountId.trim();
      if (
        (hasText(capa.investigatorAccountId) && capa.investigatorAccountId.trim() === actor) ||
        (hasText(capa.implementerAccountId) && capa.implementerAccountId.trim() === actor)
      ) {
        sodSatisfied = false;
        sodDetails.push(`closing actor ${actor} also served as investigator or implementer`);
      }
    }

    if (!sodSatisfied) {
      violations.push({
        code: 'SOD_VIOLATION_PART11',
        clause: pack.clauses.SOD_VIOLATION_PART11,
        severity: 'BLOCK',
        message: `Segregation of duties violated: ${sodDetails.join('; ')}.`,
        remediation: 'Assign an independent QA approver distinct from the investigator and implementer.',
      });
    }
  }

  // 5. Verification of Effectiveness (VoE) minimum window
  let voeElapsedDays = 0;
  const evaluatedAtMs = Date.parse(evaluatedAtUtc);
  const voeRequiredDays = Math.max(capa.voeMinWindowDays, pack.rules.minVoeWindowDays);

  if (hasText(capa.voeStartedAtUtc) && !Number.isNaN(evaluatedAtMs)) {
    const voeStartMs = Date.parse(capa.voeStartedAtUtc);
    if (!Number.isNaN(voeStartMs)) {
      voeElapsedDays = Math.max(0, Math.floor((evaluatedAtMs - voeStartMs) / MS_PER_DAY));
      if (voeElapsedDays < voeRequiredDays) {
        violations.push({
          code: 'VOE_WINDOW_ACTIVE',
          clause: pack.clauses.VOE_WINDOW_ACTIVE,
          severity: 'BLOCK',
          message: `VoE monitoring window is still active (${voeElapsedDays} of ${voeRequiredDays} required days elapsed).`,
          remediation: `Wait until at least ${voeRequiredDays} days have elapsed since VoE start (${capa.voeStartedAtUtc}).`,
        });
      }
    }
  }

  // 6. Residual RPN ceiling and reduction check
  const residualRpn = resolveResidualRpn(capa, fmeaAssessments);
  if (residualRpn !== undefined) {
    const exceedsCeiling = residualRpn > pack.rules.residualRpnMaxWithoutRiskAcceptance;
    const failedReduction = pack.rules.requireResidualRpnReduction && residualRpn >= capa.initialRpn;

    if (exceedsCeiling || failedReduction) {
      const rpnReasons: string[] = [];
      if (exceedsCeiling) {
        rpnReasons.push(
          `residual RPN ${residualRpn} exceeds policy ceiling ${pack.rules.residualRpnMaxWithoutRiskAcceptance}`,
        );
      }
      if (failedReduction) {
        rpnReasons.push(
          `residual RPN ${residualRpn} did not decrease below initial RPN ${capa.initialRpn}`,
        );
      }
      violations.push({
        code: 'RESIDUAL_RPN_EXCEEDS_CEILING',
        clause: pack.clauses.RESIDUAL_RPN_EXCEEDS_CEILING,
        severity: 'BLOCK',
        message: `Residual risk gate failed: ${rpnReasons.join('; ')}.`,
        remediation: `Implement controls reducing residual RPN below ${capa.initialRpn} and <= ${pack.rules.residualRpnMaxWithoutRiskAcceptance}.`,
      });
    }
  }

  // 7. Unlinked recurrence during active VoE window (only when closing)
  if (
    toState === 'CLOSED' &&
    pack.rules.requireZeroUnlinkedRecurrenceDuringVoe &&
    hasText(capa.voeStartedAtUtc) &&
    recurrenceEvents &&
    recurrenceEvents.length > 0 &&
    !Number.isNaN(evaluatedAtMs)
  ) {
    const voeStartMs = Date.parse(capa.voeStartedAtUtc);
    if (!Number.isNaN(voeStartMs)) {
      const unlinkedRecurrences = recurrenceEvents.filter((event) => {
        if (event.componentKey !== capa.componentKey || hasText(event.linkedCapaId)) {
          return false;
        }
        const occurredMs = Date.parse(event.occurredAtUtc);
        return !Number.isNaN(occurredMs) && occurredMs >= voeStartMs && occurredMs <= evaluatedAtMs;
      });

      if (unlinkedRecurrences.length > 0) {
        violations.push({
          code: 'RECURRENCE_DURING_VOE',
          clause: pack.clauses.VOE_WINDOW_ACTIVE,
          severity: 'BLOCK',
          message: `Found ${unlinkedRecurrences.length} unlinked nonconformance event(s) for ${capa.componentKey} during active VoE window.`,
          remediation: 'Triage and link recurring events before closing effectiveness verification.',
        });
      }
    }
  }

  return {
    capaKey: capa.capaKey,
    policyPackId: capa.policyPackId,
    fromState: capa.fsmState,
    toState,
    allowed: !violations.some((violation) => violation.severity === 'BLOCK'),
    violations,
    faultTreeDepth: ftResult.causalDepth,
    hasSystemicNode: ftResult.hasSystemicNode,
    hasCycle: ftResult.hasCycle,
    sopDriftCount,
    aiProvenanceVerified,
    sodSatisfied,
    voeElapsedDays,
    evaluatedAtUtc,
  };
}
