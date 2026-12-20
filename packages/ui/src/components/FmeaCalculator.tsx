import React, { useState } from 'react';
import type { FmeaAssessment } from '../types/contracts';
import { computeRiskBand, riskBandAppearance } from '../lib/format';
import { Button, Lozenge } from './AdsPrimitives';

export interface FmeaCalculatorProps {
  initialAssessment?: FmeaAssessment;
  residualAssessment?: FmeaAssessment;
  defaultFailureMode?: string;
  maxAllowedResidualRpn?: number;
  saving?: boolean;
  onSave?: (payload: {
    phase: 'INITIAL' | 'RESIDUAL';
    failureModeCode: string;
    severity: number;
    occurrence: number;
    detectability: number;
    rationale: string;
  }) => Promise<void> | void;
}

export function FmeaCalculator({
  initialAssessment,
  residualAssessment,
  defaultFailureMode = 'FM-CORE-01',
  maxAllowedResidualRpn = 120,
  saving = false,
  onSave,
}: FmeaCalculatorProps) {
  const [phase, setPhase] = useState<'INITIAL' | 'RESIDUAL'>(
    initialAssessment ? 'RESIDUAL' : 'INITIAL'
  );
  const seed = phase === 'RESIDUAL' ? residualAssessment ?? initialAssessment : initialAssessment;
  const [failureModeCode, setFailureModeCode] = useState(
    seed?.failureModeCode ?? defaultFailureMode
  );
  const [severity, setSeverity] = useState(seed?.severity ?? 7);
  const [occurrence, setOccurrence] = useState(seed?.occurrence ?? 5);
  const [detectability, setDetectability] = useState(seed?.detectability ?? 5);
  const [rationale, setRationale] = useState(seed?.rationale ?? '');

  const rpn = severity * occurrence * detectability;
  const band = computeRiskBand(rpn);
  const initialRpn = initialAssessment?.rpn;
  const deltaPct =
    phase === 'RESIDUAL' && initialRpn && initialRpn > 0
      ? Math.round(((rpn - initialRpn) / initialRpn) * 100)
      : null;

  const switchPhase = (next: 'INITIAL' | 'RESIDUAL') => {
    setPhase(next);
    const src = next === 'RESIDUAL' ? residualAssessment ?? initialAssessment : initialAssessment;
    if (src) {
      setFailureModeCode(src.failureModeCode);
      setSeverity(src.severity);
      setOccurrence(src.occurrence);
      setDetectability(src.detectability);
      setRationale(src.rationale ?? '');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSave) return;
    await onSave({ phase, failureModeCode, severity, occurrence, detectability, rationale });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-[4px] border border-[var(--ds-border)] bg-[var(--ds-surface-sunken)] p-0.5">
          {(['INITIAL', 'RESIDUAL'] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => switchPhase(item)}
              className={`rounded-[3px] px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                phase === item
                  ? 'bg-[var(--ds-surface-raised)] text-[var(--ds-text)] ads-raised'
                  : 'text-[var(--ds-text-subtle)] hover:text-[var(--ds-text)]'
              }`}
            >
              {item === 'INITIAL' ? 'Initial FMEA' : 'Residual FMEA'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[var(--ds-text-subtlest)]">LIVE RPN</span>
          <span className="font-mono text-[20px] font-bold leading-none text-[var(--ds-text)] tabular-nums">
            {rpn}
          </span>
          <Lozenge appearance={riskBandAppearance(band)} isBold>
            {band}
          </Lozenge>
          {deltaPct !== null && (
            <Lozenge appearance={deltaPct <= 0 ? 'success' : 'removed'}>
              {deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`}
            </Lozenge>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: 'Severity (S)', value: severity, setter: setSeverity, id: 'fmea-s', hint: '1 minor → 10 hazardous' },
          { label: 'Occurrence (O)', value: occurrence, setter: setOccurrence, id: 'fmea-o', hint: '1 rare → 10 frequent' },
          { label: 'Detectability (D)', value: detectability, setter: setDetectability, id: 'fmea-d', hint: '1 certain → 10 blind' },
        ].map((item) => (
          <div
            key={item.id}
            className="rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-surface-sunken)] p-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={item.id} className="text-[11px] font-semibold text-[var(--ds-text-subtle)]">
                {item.label}
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={item.value}
                onChange={(e) =>
                  item.setter(Math.min(10, Math.max(1, Number(e.target.value) || 1)))
                }
                aria-label={`${item.label} value`}
                className="w-12 rounded-[3px] border border-[var(--ds-border-bold)] bg-[var(--ds-surface)] px-1.5 py-0.5 text-center font-mono text-[12px] font-bold text-[var(--ds-text)] tabular-nums"
              />
            </div>
            <input
              id={item.id}
              type="range"
              min={1}
              max={10}
              value={item.value}
              onChange={(e) => item.setter(Number(e.target.value))}
              className="ads-slider mt-2"
            />
            <div className="mt-1 text-[10px] text-[var(--ds-text-subtlest)]">{item.hint}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="block text-[11px] font-semibold text-[var(--ds-text-subtle)]">
          Failure Mode Code
          <input
            type="text"
            value={failureModeCode}
            onChange={(e) => setFailureModeCode(e.target.value)}
            className="mt-1 w-full rounded-[4px] border border-[var(--ds-border-bold)] bg-[var(--ds-surface)] px-2 py-1 font-mono text-[12px] text-[var(--ds-text)]"
          />
        </label>
        <label className="block text-[11px] font-semibold text-[var(--ds-text-subtle)] sm:col-span-2">
          Assessment Rationale
          <input
            type="text"
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            placeholder="Evidence supporting this S × O × D score..."
            className="mt-1 w-full rounded-[4px] border border-[var(--ds-border-bold)] bg-[var(--ds-surface)] px-2 py-1 text-[12px] text-[var(--ds-text)]"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ds-text-subtlest)]">
        <span className="tabular-nums">
          Formula: {severity} × {occurrence} × {detectability} = <strong className="text-[var(--ds-text)]">{rpn}</strong>
          {phase === 'RESIDUAL' && rpn > maxAllowedResidualRpn && (
            <span className="ml-2 font-semibold text-[var(--ds-text-danger)]">
              Exceeds residual threshold ({maxAllowedResidualRpn})
            </span>
          )}
        </span>
        {onSave && (
          <Button type="submit" appearance="primary" size="compact" disabled={saving}>
            {saving ? 'Saving…' : `Save ${phase === 'INITIAL' ? 'Initial' : 'Residual'} FMEA`}
          </Button>
        )}
      </div>
    </form>
  );
}
