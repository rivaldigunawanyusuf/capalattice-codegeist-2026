import React, { useEffect, useRef, useState } from 'react';
import { workflowRules } from '@forge/jira-bridge';
import {
  FSM_STATE_ORDER,
  type CapaFsmState,
  type PolicyPackId,
  type ValidatorConfig,
} from '../../types/contracts';
import { useForgeTheme } from '../../hooks/useForgeTheme';
import { useForgeContext } from '../../hooks/useForgeContext';
import { useForgeApi } from '../../hooks/useForgeApi';
import { FSM_FULL_LABELS, POLICY_PACK_LABELS } from '../../lib/format';
import {
  BrandMark,
  Button,
  Lozenge,
  PreviewModePill,
  SectionMessage,
} from '../../components/AdsPrimitives';

type ConfigMode = 'create' | 'edit' | 'view';

function parseStoredConfig(raw: unknown): Partial<ValidatorConfig> | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Partial<ValidatorConfig>) : null;
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object') {
    return raw as Partial<ValidatorConfig>;
  }
  return null;
}

const DEFAULT_CONFIG: ValidatorConfig = {
  policyPackId: 'fda-qmsr-iso13485-capa',
  targetState: 'ACTION_PLAN',
  maxResidualRpn: 120,
  blockHumanErrorRca: true,
  blockSopDrift: true,
  requireAiProvenance: true,
  minFaultTreeDepth: 2,
};

export function App() {
  const { colorMode, toggleColorMode } = useForgeTheme();
  const { context, isForge, loading: ctxLoading } = useForgeContext();
  const api = useForgeApi(isForge);

  const [mode, setMode] = useState<ConfigMode>('create');
  const [config, setConfig] = useState<ValidatorConfig>(DEFAULT_CONFIG);
  const [ready, setReady] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const configRef = useRef<ValidatorConfig>(config);
  configRef.current = config;

  useEffect(() => {
    if (ctxLoading) return;
    let active = true;

    const init = async () => {
      const ext = context?.extension as
        | { config?: { mode?: string }; validatorConfig?: unknown; configuration?: unknown }
        | undefined;
      const rawMode = ext?.config?.mode;
      const detectedMode: ConfigMode =
        rawMode === 'view' ? 'view' : rawMode === 'edit' ? 'edit' : 'create';
      if (active) setMode(detectedMode);

      const stored = parseStoredConfig(ext?.validatorConfig ?? ext?.configuration);
      try {
        const defaults = await api.getValidatorConfigDefaults();
        if (active) {
          setConfig({
            ...defaults,
            ...(stored ?? {}),
          });
        }
      } catch {
        if (active && stored) {
          setConfig({ ...DEFAULT_CONFIG, ...stored });
        }
      } finally {
        if (active) setReady(true);
      }
    };

    void init();

    return () => {
      active = false;
    };
  }, [api, context, ctxLoading]);

  useEffect(() => {
    if (!isForge || mode === 'view') return;
    try {
      void workflowRules.onConfigure(() => JSON.stringify(configRef.current));
    } catch {
      // Outside Jira workflow editor context.
    }
  }, [isForge, mode]);

  const isReadOnly = mode === 'view';

  return (
    <div className="bg-[var(--ds-surface)] text-[var(--ds-text)] p-4 space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ds-border)] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <BrandMark size={22} />
          <h1 className="m-0 text-[15px] font-bold text-[var(--ds-text)]">
            CapaLattice Workflow Validator Policy
          </h1>
          <Lozenge appearance={mode === 'view' ? 'default' : 'inprogress'}>
            Mode: {mode}
          </Lozenge>
          <PreviewModePill isPreview={api.isPreviewMode} />
        </div>
        {api.isPreviewMode && (
          <Button size="compact" appearance="subtle" onClick={toggleColorMode}>
            {colorMode === 'dark' ? 'Light' : 'Dark'}
          </Button>
        )}
      </header>

      {!ready ? (
        <div className="text-[12px] text-[var(--ds-text-subtle)]">Loading validator configuration…</div>
      ) : (
        <div className="space-y-4">
          {savedMessage && <SectionMessage appearance="success" title={savedMessage} />}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-[12px] font-semibold text-[var(--ds-text-subtle)]">
              Regulatory Ruleset
              <select
                disabled={isReadOnly}
                value={config.policyPackId}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    policyPackId: e.target.value as PolicyPackId,
                  }))
                }
                className="mt-1 w-full rounded-[4px] border border-[var(--ds-border-bold)] bg-[var(--ds-surface)] px-2.5 py-1.5 text-[13px] text-[var(--ds-text)] disabled:opacity-60"
              >
                {(Object.keys(POLICY_PACK_LABELS) as PolicyPackId[]).map((id) => (
                  <option key={id} value={id}>
                    {POLICY_PACK_LABELS[id]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-[12px] font-semibold text-[var(--ds-text-subtle)]">
              Target FSM Gate State
              <select
                disabled={isReadOnly}
                value={config.targetState}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    targetState: e.target.value as CapaFsmState,
                  }))
                }
                className="mt-1 w-full rounded-[4px] border border-[var(--ds-border-bold)] bg-[var(--ds-surface)] px-2.5 py-1.5 text-[13px] text-[var(--ds-text)] disabled:opacity-60"
              >
                {FSM_STATE_ORDER.map((state) => (
                  <option key={state} value={state}>
                    {FSM_FULL_LABELS[state]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-[12px] font-semibold text-[var(--ds-text-subtle)]">
              Max Residual FMEA RPN Threshold (1–1000)
              <input
                type="number"
                min={1}
                max={1000}
                disabled={isReadOnly}
                value={config.maxResidualRpn}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    maxResidualRpn: Math.min(1000, Math.max(1, Number(e.target.value) || 120)),
                  }))
                }
                className="mt-1 w-full rounded-[4px] border border-[var(--ds-border-bold)] bg-[var(--ds-surface)] px-2.5 py-1.5 font-mono text-[13px] text-[var(--ds-text)] tabular-nums disabled:opacity-60"
              />
            </label>

            <label className="block text-[12px] font-semibold text-[var(--ds-text-subtle)]">
              Minimum Systemic Fault-Tree Depth
              <input
                type="number"
                min={1}
                max={6}
                disabled={isReadOnly}
                value={config.minFaultTreeDepth}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    minFaultTreeDepth: Math.min(6, Math.max(1, Number(e.target.value) || 2)),
                  }))
                }
                className="mt-1 w-full rounded-[4px] border border-[var(--ds-border-bold)] bg-[var(--ds-surface)] px-2.5 py-1.5 font-mono text-[13px] text-[var(--ds-text)] tabular-nums disabled:opacity-60"
              />
            </label>
          </div>

          <fieldset className="space-y-2.5 rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-surface-sunken)] p-3">
            <legend className="px-1 text-[11px] font-bold uppercase tracking-wide text-[var(--ds-text-subtlest)]">
              Deterministic Transition Blockers
            </legend>

            <label className="flex items-start gap-2.5 text-[12px] text-[var(--ds-text)]">
              <input
                type="checkbox"
                disabled={isReadOnly}
                checked={config.blockHumanErrorRca}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, blockHumanErrorRca: e.target.checked }))
                }
                className="mt-0.5"
              />
              <span>
                <strong>Anti-Human-Error Gate</strong>
                <span className="block text-[11px] text-[var(--ds-text-subtle)]">
                  Reject superficial RCAs citing operator error without a systemic Fault-Tree node (ISO 13485 §8.5.2c).
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-[12px] text-[var(--ds-text)]">
              <input
                type="checkbox"
                disabled={isReadOnly}
                checked={config.blockSopDrift}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, blockSopDrift: e.target.checked }))
                }
                className="mt-0.5"
              />
              <span>
                <strong>SOP SHA-256 Drift Blocker</strong>
                <span className="block text-[11px] text-[var(--ds-text-subtle)]">
                  Block transition when any linked Confluence SOP differs from its pinned baseline SHA-256.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-[12px] text-[var(--ds-text)]">
              <input
                type="checkbox"
                disabled={isReadOnly}
                checked={config.requireAiProvenance}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, requireAiProvenance: e.target.checked }))
                }
                className="mt-0.5"
              />
              <span>
                <strong>AI-Provenance Attestation Check</strong>
                <span className="block text-[11px] text-[var(--ds-text-subtle)]">
                  Require verified prompt digest and passing tests for AI-assisted fixes (EU DORA Art. 9 / ISO 27001 A.8.32).
                </span>
              </span>
            </label>
          </fieldset>

          <div className="rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-surface-sunken)] p-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ds-text-subtlest)]">
              Serialized Jira Validator Payload (`workflowRules.onConfigure`)
            </div>
            <pre className="mt-1 mb-0 overflow-x-auto font-mono text-[11px] leading-4 text-[var(--ds-text)]">
              {JSON.stringify(config, null, 2)}
            </pre>
          </div>

          {api.isPreviewMode && !isReadOnly && (
            <Button
              appearance="primary"
              size="compact"
              onClick={() =>
                setSavedMessage(
                  'Local Preview Mode: configuration serialized cleanly for workflowRules.onConfigure().'
                )
              }
            >
              Preview Serialized Save
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
