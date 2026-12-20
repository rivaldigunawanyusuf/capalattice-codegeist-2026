import React from 'react';
import { FSM_STATE_ORDER, type CapaFsmState } from '../types/contracts';
import { FSM_FULL_LABELS, FSM_LABELS } from '../lib/format';

export interface CapaStepperProps {
  currentState: CapaFsmState;
  blocked?: boolean;
  compact?: boolean;
  onSelectState?: (state: CapaFsmState) => void;
}

export function CapaStepper({
  currentState,
  blocked = false,
  compact = false,
  onSelectState,
}: CapaStepperProps) {
  const currentIdx = FSM_STATE_ORDER.indexOf(currentState);

  return (
    <div className="w-full" role="region" aria-label="CAPA lifecycle progress">
      <ol className="flex items-start justify-between gap-1 overflow-x-auto pb-1">
        {FSM_STATE_ORDER.map((state, idx) => {
          const isVisited = idx < currentIdx || (state === 'CLOSED' && currentState === 'CLOSED');
          const isCurrent = idx === currentIdx && state !== 'CLOSED';
          const isBlocked = isCurrent && blocked;
          const isLast = idx === FSM_STATE_ORDER.length - 1;

          const circleClass = isVisited
            ? 'bg-[var(--ds-background-success-bold)] text-[var(--ds-text-inverse)] border-transparent'
            : isBlocked
              ? 'bg-[var(--ds-background-danger-bold)] text-[var(--ds-text-inverse)] ring-2 ring-[var(--ds-text-danger)]/50 border-transparent'
              : isCurrent
                ? 'bg-[var(--ds-background-brand-bold)] text-[var(--ds-text-inverse)] ring-2 ring-[var(--ds-link)]/35 border-transparent'
                : 'bg-[var(--ds-surface-sunken)] text-[var(--ds-text-subtlest)] border-[var(--ds-border-bold)]';

          const labelClass = isBlocked
            ? 'text-[var(--ds-text-danger)] font-bold'
            : isCurrent
              ? 'text-[var(--ds-text)] font-bold'
              : isVisited
                ? 'text-[var(--ds-text-subtle)] font-medium'
                : 'text-[var(--ds-text-subtlest)]';

          return (
            <li
              key={state}
              className="relative flex min-w-[68px] flex-1 flex-col items-center text-center"
              aria-current={idx === currentIdx ? 'step' : undefined}
            >
              {!isLast && (
                <span
                  aria-hidden="true"
                  className={`absolute top-[11px] left-[50%] right-[-50%] h-[2px] ${
                    idx < currentIdx
                      ? 'bg-[var(--ds-background-success-bold)]'
                      : 'bg-[var(--ds-border)]'
                  }`}
                />
              )}
              <button
                type="button"
                disabled={!onSelectState}
                onClick={() => onSelectState?.(state)}
                title={FSM_FULL_LABELS[state]}
                className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-bold transition-transform ${circleClass} ${
                  onSelectState ? 'cursor-pointer hover:scale-105' : 'cursor-default'
                }`}
              >
                {isVisited ? '✓' : isBlocked ? '!' : idx + 1}
              </button>
              <span className={`mt-1.5 leading-tight ${compact ? 'text-[10px]' : 'text-[11px]'} ${labelClass}`}>
                {FSM_LABELS[state]}
                {isBlocked && <span className="block text-[9px] font-semibold">(Blocked)</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
