import React, { useState } from 'react';
import { BrandMark, Button, Lozenge } from './AdsPrimitives';

export interface SandboxSeederConsoleProps {
  busy?: boolean;
  isEmpty?: boolean;
  onSeed: (options: { createLiveArtifacts: boolean }) => Promise<void> | void;
  onReset?: () => Promise<void> | void;
}

const SCENARIO_CARDS = [
  {
    key: 'CAPA-101',
    badge: 'FDA QMSR · BLOCKED',
    badgeAppearance: 'removed' as const,
    border: 'border-[var(--ds-background-danger-bold)]/70',
    title: 'Infusion Pump Alarm Silence Bug',
    bullets: [
      'Superficial "human error" RCA flag',
      'Confluence SOP-ALM-04 SHA-256 drift',
      '21 CFR Part 11 SoD violation',
    ],
  },
  {
    key: 'CAPA-102',
    badge: 'IEC 62304 · PASSED',
    badgeAppearance: 'success' as const,
    border: 'border-[var(--ds-background-success-bold)]/70',
    title: 'Battery Telemetry Threshold Drift',
    bullets: [
      'Depth-3 systemic Fault-Tree DAG',
      'FMEA RPN reduced 280 → 56 (−80%)',
      'AI provenance attested & QA signed',
    ],
  },
  {
    key: 'NC-CLUSTER-09',
    badge: 'CLUSTER · ESCALATE',
    badgeAppearance: 'moved' as const,
    border: 'border-[var(--ds-background-warning-bold)]/70',
    title: 'BLE Pairing Drops (4 / 22d)',
    bullets: [
      'Rolling 30-day recurrence trigger',
      'Grouped by component + failure mode',
      '1-click promote to draft CAPA',
    ],
  },
  {
    key: 'CAPA-204',
    badge: 'EU DORA · BLOCKED',
    badgeAppearance: 'new' as const,
    border: 'border-[var(--ds-background-discovery-bold)]/70',
    title: 'Payment Settlement AI Hotfix',
    bullets: [
      'DORA Art. 9(4)(e) / ISO 27001 A.8.32',
      'Missing AI provenance attestation',
      'SOC 2 CC8.1 verification check',
    ],
  },
];

export function SandboxSeederConsole({
  busy = false,
  isEmpty = false,
  onSeed,
  onReset,
}: SandboxSeederConsoleProps) {
  const [createLiveArtifacts, setCreateLiveArtifacts] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);

  return (
    <div className="rounded-[8px] border border-[var(--ds-border)] bg-[var(--ds-surface-raised)] p-5 ads-raised">
      <div className="text-center">
        <div className="mb-2 flex justify-center">
          <BrandMark size={32} />
        </div>
        <h2 className="m-0 text-[20px] font-bold leading-7 text-[var(--ds-text)]">
          {isEmpty
            ? 'Welcome to CapaLattice: 1-Click Regulated Sandbox'
            : 'Regulated Demo Sandbox Controls'}
        </h2>
        <p className="mx-auto mt-1 max-w-[640px] text-[13px] text-[var(--ds-text-subtle)]">
          {isEmpty
            ? 'Blank test site detected. Seed 4 realistic multi-vertical compliance scenarios into Forge SQL with a real SHA-256 hash chain.'
            : 'Idempotently re-seed or reset the 4 regulated compliance scenarios inside Forge SQL.'}
        </p>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {SCENARIO_CARDS.map((card) => (
          <div
            key={card.key}
            className={`rounded-[6px] border ${card.border} bg-[var(--ds-surface-sunken)] p-3.5`}
          >
            <Lozenge appearance={card.badgeAppearance} isBold>
              {card.badge}
            </Lozenge>
            <div className="mt-2 font-mono text-[15px] font-bold text-[var(--ds-text)]">
              {card.key}
            </div>
            <div className="mt-0.5 text-[12px] font-semibold text-[var(--ds-text)]">
              {card.title}
            </div>
            <ul className="mt-2.5 mb-0 list-disc space-y-1 pl-4 text-[11px] leading-4 text-[var(--ds-text-subtle)]">
              {card.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="mt-5 flex flex-col items-center gap-3">
        <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] text-[var(--ds-text-subtle)]">
          <input
            data-testid="checkbox-live-artifacts"
            type="checkbox"
            checked={createLiveArtifacts}
            onChange={(e) => setCreateLiveArtifacts(e.target.checked)}
          />
          Also create live Jira issues & Confluence SOP sample pages (optional)
        </label>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            data-testid="btn-seed-sandbox"
            appearance="primary"
            disabled={busy}
            onClick={() => void onSeed({ createLiveArtifacts })}
          >
            {busy ? 'Seeding…' : 'Seed Regulated Sandbox'}
          </Button>

          {onReset && !confirmingReset && (
            <Button data-testid="btn-reset-sandbox" disabled={busy} onClick={() => setConfirmingReset(true)}>
              Reset Demo Data
            </Button>
          )}

          {onReset && confirmingReset && (
            <div className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--ds-background-danger-bold)]/60 bg-[var(--ds-background-danger)] px-2.5 py-1">
              <span className="text-[12px] font-semibold text-[var(--ds-text-danger)]">
                Delete sandbox records?
              </span>
              <Button
                data-testid="btn-confirm-reset"
                size="compact"
                appearance="danger"
                disabled={busy}
                onClick={() => {
                  setConfirmingReset(false);
                  void onReset();
                }}
              >
                Confirm Reset
              </Button>
              <Button
                size="compact"
                appearance="subtle"
                onClick={() => setConfirmingReset(false)}
              >
                Cancel
              </Button>
            </div>
          )}
        </div>

        <p className="m-0 text-[11px] text-[var(--ds-text-subtlest)]">
          Idempotent seed · Real SHA-256 hash chain computed inside Forge SQL · Zero external egress
        </p>
      </div>
    </div>
  );
}
