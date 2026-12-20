/**
 * Jira Workflow Validator Lambda for CapaLattice compliance gates.
 * Enforces deterministic 7-state FSM, Fault-Tree anti-human-error RCA,
 * SOP SHA-256 drift, AI provenance, and 21 CFR Part 11 SoD checks.
 */

import { randomUUID } from 'node:crypto';
import {
  evaluateCapaGate,
  getAllowedNextStates,
  type AiProvenanceAttestation,
  type CapaFsmState,
  type CapaRecord,
  type FaultTreeNode,
  type FmeaAssessment,
  type GateEvaluationResult,
  type NonconformanceEvent,
  type PolicyPackId,
  type SopSnapshot,
} from '@capalattice/domain-rules';
import {
  CapaRepository,
  type AppendLedgerEventInput,
  type PolicyEvaluationRecord,
} from '../db/repositories';
import { createForgeSqlExecutor } from '../db/sqlClient';

export interface ValidatorConfiguration {
  policyPackId?: PolicyPackId;
  maxResidualRpn?: number;
  enforceAntiHumanError?: boolean;
  blockHumanErrorRca?: boolean;
  blockOnSopDrift?: boolean;
  blockSopDrift?: boolean;
  requireAiProvenance?: boolean;
  minFaultTreeDepth?: number;
  targetState?: CapaFsmState;
}

export interface WorkflowValidatorArgs {
  issue?: {
    id?: string;
    key?: string;
    fields?: {
      status?: {
        name?: string;
      };
    };
  };
  user?: {
    accountId?: string;
  };
  transition?: {
    from?: {
      name?: string;
    };
    to?: {
      name?: string;
    };
  };
  configuration?: ValidatorConfiguration | string;
}

export interface WorkflowValidatorResponse {
  result: boolean;
  errorMessage?: string;
}

export interface ValidatorRepository {
  getCapaByJiraIssueKey(issueKey: string): Promise<CapaRecord | null>;
  listFaultTreeNodes(capaId: string): Promise<FaultTreeNode[]>;
  listFmeaAssessments(capaId: string): Promise<FmeaAssessment[]>;
  listSopSnapshots(capaId: string): Promise<SopSnapshot[]>;
  listAiProvenance(capaId: string): Promise<AiProvenanceAttestation[]>;
  listNonconformanceEvents(): Promise<NonconformanceEvent[]>;
  addPolicyEvaluation(ev: PolicyEvaluationRecord): Promise<PolicyEvaluationRecord>;
  appendLedgerEvent(input: AppendLedgerEventInput): Promise<unknown>;
}

const VALID_STATES: ReadonlySet<string> = new Set<CapaFsmState>([
  'INITIATED',
  'CONTAINMENT',
  'ROOT_CAUSE_ANALYSIS',
  'ACTION_PLAN',
  'IMPLEMENTATION',
  'EFFECTIVENESS_VERIFICATION',
  'CLOSED',
]);

function mapStatusNameToState(name: string | undefined): CapaFsmState | undefined {
  if (!name) return undefined;
  const normalized = name
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

  if (VALID_STATES.has(normalized)) {
    return normalized as CapaFsmState;
  }
  if (normalized.includes('CONTAIN')) return 'CONTAINMENT';
  if (normalized.includes('ROOT_CAUSE') || normalized === 'RCA') return 'ROOT_CAUSE_ANALYSIS';
  if (normalized.includes('ACTION')) return 'ACTION_PLAN';
  if (normalized.includes('IMPLEMENT')) return 'IMPLEMENTATION';
  if (normalized.includes('EFFECT') || normalized.includes('VOE') || normalized.includes('VERIF')) {
    return 'EFFECTIVENESS_VERIFICATION';
  }
  if (normalized.includes('CLOSE') || normalized === 'DONE' || normalized === 'RESOLVED') {
    return 'CLOSED';
  }
  if (normalized.includes('INIT') || normalized.includes('OPEN') || normalized.includes('TO_DO')) {
    return 'INITIATED';
  }
  return undefined;
}

function parseValidatorConfiguration(
  raw: ValidatorConfiguration | string | undefined,
): ValidatorConfiguration | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as ValidatorConfiguration;
      }
      return undefined;
    } catch {
      return undefined;
    }
  }
  return raw;
}

function resolveTargetState(
  capa: CapaRecord,
  args: WorkflowValidatorArgs,
  config: ValidatorConfiguration | undefined,
): CapaFsmState {
  const configured = config?.targetState;
  if (configured && VALID_STATES.has(configured)) {
    return configured;
  }
  const fromTransition = mapStatusNameToState(args.transition?.to?.name);
  if (fromTransition) {
    return fromTransition;
  }
  const allowedNext = getAllowedNextStates(capa.fsmState);
  return allowedNext[0] ?? capa.fsmState;
}

function applyValidatorConfiguration(
  evaluation: GateEvaluationResult,
  config: ValidatorConfiguration | undefined,
  capa: CapaRecord,
  fmeaAssessments: FmeaAssessment[],
): GateEvaluationResult {
  if (!config) {
    return evaluation;
  }

  const antiHumanErrorEnabled =
    config.enforceAntiHumanError ?? config.blockHumanErrorRca ?? true;
  const sopDriftBlocked = config.blockOnSopDrift ?? config.blockSopDrift ?? true;
  const aiProvenanceRequired = config.requireAiProvenance ?? true;

  let violations = evaluation.violations.filter((violation) => {
    if (!antiHumanErrorEnabled && violation.code === 'RCA_SUPERFICIAL_HUMAN_ERROR') {
      return false;
    }
    if (!sopDriftBlocked && violation.code === 'SOP_DRIFT_DETECTED') {
      return false;
    }
    if (!aiProvenanceRequired && violation.code === 'AI_PROVENANCE_MISSING') {
      return false;
    }
    return true;
  });

  if (
    typeof config.minFaultTreeDepth === 'number' &&
    Number.isFinite(config.minFaultTreeDepth) &&
    config.minFaultTreeDepth > 0 &&
    evaluation.faultTreeDepth < config.minFaultTreeDepth &&
    !violations.some((v) => v.code === 'FAULT_TREE_DEPTH_TOO_SHALLOW')
  ) {
    violations = [
      ...violations,
      {
        code: 'FAULT_TREE_DEPTH_TOO_SHALLOW',
        clause: 'Workflow Validator Configuration',
        severity: 'BLOCK',
        message: `Fault-Tree depth ${evaluation.faultTreeDepth} is below configured minimum ${config.minFaultTreeDepth}.`,
        remediation: `Expand causal Fault-Tree depth to >= ${config.minFaultTreeDepth} before transitioning ${capa.capaKey}.`,
      },
    ];
  }

  if (typeof config.maxResidualRpn === 'number' && Number.isFinite(config.maxResidualRpn)) {
    const residualEntry = fmeaAssessments
      .filter((item) => item.phase === 'RESIDUAL')
      .sort((a, b) => Date.parse(b.assessedAtUtc) - Date.parse(a.assessedAtUtc))[0];
    const residualRpn = capa.residualRpn ?? residualEntry?.rpn;
    if (
      typeof residualRpn === 'number' &&
      residualRpn > config.maxResidualRpn &&
      !violations.some((v) => v.code === 'RESIDUAL_RPN_EXCEEDS_CEILING')
    ) {
      violations = [
        ...violations,
        {
          code: 'RESIDUAL_RPN_EXCEEDS_CEILING',
          clause: 'Workflow Validator Configuration',
          severity: 'BLOCK',
          message: `Residual RPN ${residualRpn} exceeds configured validator ceiling ${config.maxResidualRpn}.`,
          remediation: `Reduce residual RPN to <= ${config.maxResidualRpn} before transitioning ${capa.capaKey}.`,
        },
      ];
    }
  }

  return {
    ...evaluation,
    violations,
    allowed: !violations.some((v) => v.severity === 'BLOCK'),
  };
}

function formatBlockMessage(capaKey: string, evaluation: GateEvaluationResult): string {
  const blocking = evaluation.violations.filter((v) => v.severity === 'BLOCK');
  const details = blocking
    .map((v) => `[${v.code} | ${v.clause}] ${v.message}`)
    .join('; ');
  return `CapaLattice blocked transition ${evaluation.fromState} -> ${evaluation.toState} for ${capaKey}: ${details}`;
}

export function createWorkflowValidator(
  repo: ValidatorRepository,
  nowProvider: () => string = () => new Date().toISOString(),
): (args: WorkflowValidatorArgs) => Promise<WorkflowValidatorResponse> {
  return async (args: WorkflowValidatorArgs): Promise<WorkflowValidatorResponse> => {
    const issueKey = args.issue?.key?.trim();
    if (!issueKey) {
      return { result: true };
    }

    const capa = await repo.getCapaByJiraIssueKey(issueKey);
    if (!capa) {
      return { result: true };
    }

    const actorAccountId = args.user?.accountId?.trim() || 'system:unknown';
    const evaluatedAtUtc = nowProvider();
    const config = parseValidatorConfiguration(args.configuration);

    const effectiveCapa: CapaRecord =
      config?.policyPackId && config.policyPackId !== capa.policyPackId
        ? { ...capa, policyPackId: config.policyPackId }
        : capa;

    const toState = resolveTargetState(effectiveCapa, args, config);

    const [faultTreeNodes, fmeaAssessments, sopSnapshots, aiProvenance, recurrenceEvents] =
      await Promise.all([
        repo.listFaultTreeNodes(effectiveCapa.id),
        repo.listFmeaAssessments(effectiveCapa.id),
        repo.listSopSnapshots(effectiveCapa.id),
        repo.listAiProvenance(effectiveCapa.id),
        repo.listNonconformanceEvents(),
      ]);

    const rawEvaluation = evaluateCapaGate({
      capa: effectiveCapa,
      toState,
      faultTreeNodes,
      fmeaAssessments,
      sopSnapshots,
      aiProvenance,
      recurrenceEvents,
      actorAccountId,
      evaluatedAtUtc,
    });

    const evaluation = applyValidatorConfiguration(
      rawEvaluation,
      config,
      effectiveCapa,
      fmeaAssessments,
    );

    await repo.addPolicyEvaluation({
      id: randomUUID(),
      capaId: effectiveCapa.id,
      policyPackId: evaluation.policyPackId,
      fromState: evaluation.fromState,
      toState: evaluation.toState,
      allowed: evaluation.allowed,
      violations: evaluation.violations,
      actorAccountId,
      evaluatedAtUtc,
    });

    if (!evaluation.allowed) {
      await repo.appendLedgerEvent({
        id: randomUUID(),
        capaId: effectiveCapa.id,
        eventType: 'GATE_BLOCKED',
        actorAccountId,
        payload: {
          jiraIssueKey: issueKey,
          capaKey: effectiveCapa.capaKey,
          fromState: evaluation.fromState,
          toState: evaluation.toState,
          violationCodes: evaluation.violations.map((v) => v.code),
          policyPackId: evaluation.policyPackId,
        },
        recordedAtUtc: evaluatedAtUtc,
      });

      return {
        result: false,
        errorMessage: formatBlockMessage(effectiveCapa.capaKey, evaluation),
      };
    }

    return { result: true };
  };
}

let cachedValidator: ((args: WorkflowValidatorArgs) => Promise<WorkflowValidatorResponse>) | null =
  null;

export async function workflowValidatorHandler(
  args: WorkflowValidatorArgs,
): Promise<WorkflowValidatorResponse> {
  if (!cachedValidator) {
    const repo = new CapaRepository(createForgeSqlExecutor());
    cachedValidator = createWorkflowValidator(repo);
  }
  return cachedValidator(args);
}
