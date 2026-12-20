import React from 'react';
import type { SopDriftStatus } from '../types/contracts';
import { formatUtcDate, shortHash } from '../lib/format';
import { Button, Lozenge } from './AdsPrimitives';

export interface SopDriftBadgeProps {
  sopCode: string;
  sopTitle: string;
  baselineVersion: number;
  baselineSha256: string;
  latestVersion: number;
  latestSha256: string;
  driftStatus: SopDriftStatus;
  lastCheckedAtUtc?: string;
  busy?: boolean;
  onVerify?: () => Promise<void> | void;
  onRebaseline?: () => Promise<void> | void;
}

export function SopDriftBadge({
  sopCode,
  sopTitle,
  baselineVersion,
  baselineSha256,
  latestVersion,
  latestSha256,
  driftStatus,
  lastCheckedAtUtc,
  busy = false,
  onVerify,
  onRebaseline,
}: SopDriftBadgeProps) {
  const appearance =
    driftStatus === 'SYNCED' ? 'success' : driftStatus === 'DRIFT_DETECTED' ? 'moved' : 'default';
  const label =
    driftStatus === 'SYNCED'
      ? 'SYNCED'
      : driftStatus === 'DRIFT_DETECTED'
        ? 'DRIFT DETECTED'
        : 'UNVERIFIED';
  const hashesMatch = baselineSha256 === latestSha256;

  return (
    <div
      className={`rounded-[6px] border p-3 ${
        driftStatus === 'DRIFT_DETECTED'
          ? 'border-[var(--ds-background-warning-bold)]/70 bg-[var(--ds-background-warning)]'
          : 'border-[var(--ds-border)] bg-[var(--ds-surface-sunken)]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[12px] font-bold text-[var(--ds-text)]">{sopCode}</span>
            <Lozenge appearance={appearance} isBold={driftStatus === 'DRIFT_DETECTED'}>
              {label}
            </Lozenge>
            <span className="text-[11px] font-medium text-[var(--ds-text-subtle)] tabular-nums">
              v{baselineVersion} → v{latestVersion}
            </span>
          </div>
          <div className="mt-0.5 text-[12px] text-[var(--ds-text)]">{sopTitle}</div>
        </div>
        {(onVerify || onRebaseline) && (
          <div className="flex items-center gap-1.5">
            {onVerify && (
              <Button size="compact" disabled={busy} onClick={() => void onVerify()}>
                Re-verify
              </Button>
            )}
            {onRebaseline && driftStatus !== 'SYNCED' && (
              <Button
                size="compact"
                appearance="warning"
                disabled={busy}
                onClick={() => void onRebaseline()}
              >
                Re-baseline
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="mt-2.5 grid grid-cols-1 gap-1.5 font-mono text-[11px] sm:grid-cols-2">
        <div className="rounded-[4px] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-2 py-1">
          <div className="font-sans text-[10px] font-semibold uppercase tracking-wide text-[var(--ds-text-subtlest)]">
            Pinned Baseline (v{baselineVersion})
          </div>
          <div className="truncate text-[var(--ds-text)]" title={baselineSha256}>
            {shortHash(baselineSha256, 12, 8)}
          </div>
        </div>
        <div className="rounded-[4px] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-2 py-1">
          <div className="font-sans text-[10px] font-semibold uppercase tracking-wide text-[var(--ds-text-subtlest)]">
            Latest Confluence (v{latestVersion})
          </div>
          <div
            className={`truncate ${hashesMatch ? 'text-[var(--ds-text-success)]' : 'font-bold text-[var(--ds-text-warning)]'}`}
            title={latestSha256}
          >
            {shortHash(latestSha256, 12, 8)}
          </div>
        </div>
      </div>

      {lastCheckedAtUtc && (
        <div className="mt-1.5 text-[10px] text-[var(--ds-text-subtlest)]">
          Last verified: {formatUtcDate(lastCheckedAtUtc)}
        </div>
      )}
    </div>
  );
}
