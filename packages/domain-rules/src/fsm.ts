/**
 * Deterministic 7-state CAPA finite state machine helpers.
 */

import { ALLOWED_FSM_TRANSITIONS, type CapaFsmState } from './contracts.js';

export const CAPA_FSM_STATE_ORDER: readonly CapaFsmState[] = [
  'INITIATED',
  'CONTAINMENT',
  'ROOT_CAUSE_ANALYSIS',
  'ACTION_PLAN',
  'IMPLEMENTATION',
  'EFFECTIVENESS_VERIFICATION',
  'CLOSED',
] as const;

export const CAPA_FSM_STATE_LABELS: Record<CapaFsmState, string> = {
  INITIATED: 'Initiated',
  CONTAINMENT: 'Containment',
  ROOT_CAUSE_ANALYSIS: 'Root Cause Analysis',
  ACTION_PLAN: 'Action Plan',
  IMPLEMENTATION: 'Implementation',
  EFFECTIVENESS_VERIFICATION: 'Effectiveness Verification',
  CLOSED: 'Closed',
};

export function getStateIndex(state: CapaFsmState): number {
  return CAPA_FSM_STATE_ORDER.indexOf(state);
}

export function getAllowedNextStates(state: CapaFsmState): CapaFsmState[] {
  const allowed = ALLOWED_FSM_TRANSITIONS[state];
  return allowed ? [...allowed] : [];
}

export function isTransitionAllowed(fromState: CapaFsmState, toState: CapaFsmState): boolean {
  const allowed = ALLOWED_FSM_TRANSITIONS[fromState];
  return Array.isArray(allowed) && allowed.includes(toState);
}

export function assertValidTransition(fromState: CapaFsmState, toState: CapaFsmState): void {
  if (!isTransitionAllowed(fromState, toState)) {
    const allowed = getAllowedNextStates(fromState);
    const allowedText = allowed.length > 0 ? allowed.join(', ') : 'none (terminal state)';
    throw new Error(
      `Invalid CAPA state transition from ${fromState} to ${toState}. Allowed next states: ${allowedText}.`,
    );
  }
}
