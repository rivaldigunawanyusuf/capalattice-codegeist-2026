import React, { useCallback, useEffect, useState } from 'react';
import { router } from '@forge/bridge';
import type { ConfluenceSopStatus } from '../../types/contracts';
import { useForgeTheme } from '../../hooks/useForgeTheme';
import { useForgeContext } from '../../hooks/useForgeContext';
import { useForgeApi } from '../../hooks/useForgeApi';
import { FSM_LABELS, POLICY_PACK_LABELS } from '../../lib/format';
import {
  BrandMark,
  Button,
  Lozenge,
  PreviewModePill,
  SectionMessage,
} from '../../components/AdsPrimitives';
import { SopDriftBadge } from '../../components/SopDriftBadge';

export function App() {
  const { colorMode, toggleColorMode } = useForgeTheme();
  const { context, isForge, loading: ctxLoading } = useForgeContext();
  const api = useForgeApi(isForge);

  const pageId = (context?.extension as { content?: { id?: string } } | undefined)?.content?.id;
  const [status, setStatus] = useState<ConfluenceSopStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getConfluenceSopStatus(pageId);
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch SOP drift status.');
    } finally {
      setLoading(false);
    }
  }, [api, pageId]);

  useEffect(() => {
    if (!ctxLoading) {
      void load();
    }
  }, [ctxLoading, load]);

  const handleVerify = async () => {
    if (!status) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.verifySopDrift(undefined, status.confluencePageId);
      if ('linkedCapas' in res) setStatus(res);
      setNotice('SOP SHA-256 hash re-verified against Confluence.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRebaseline = async () => {
    if (!status) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.rebaselineSop(status.confluencePageId);
      if ('linkedCapas' in res) setStatus(res);
      setNotice(`Baseline updated to v${status.latestVersion}. Linked CAPA drift blocks cleared.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-baseline failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenIssue = async (issueKey?: string) => {
    if (!issueKey || !isForge) return;
    try {
      await router.open(`/browse/${issueKey}`);
    } catch {
      // Navigation blocked or unavailable in current host.
    }
  };

  if (loading) {
    return (
      <div className="min-h-[340px] p-5 text-[13px] text-[var(--ds-text-subtle)]">
        Checking SOP baseline seal…
      </div>
    );
  }

  if (error && !status) {
    return (
      <div className="min-h-[340px] p-5">
        <SectionMessage appearance="error" title="SOP Baseline unavailable">
          {error}
        </SectionMessage>
      </div>
    );
  }

  if (!status) return null;

  return (
    <div className="min-h-[340px] overflow-y-auto bg-[var(--ds-surface)] text-[var(--ds-text)] p-5 space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BrandMark size={20} />
          <h1 className="m-0 text-[14px] font-bold text-[var(--ds-text)]">
            CapaLattice SOP Baseline Seal
          </h1>
          <Lozenge
            appearance={
              status.driftStatus === 'SYNCED'
                ? 'success'
                : status.driftStatus === 'DRIFT_DETECTED'
                  ? 'moved'
                  : 'default'
            }
            isBold={status.driftStatus === 'DRIFT_DETECTED'}
          >
            {status.driftStatus === 'DRIFT_DETECTED' ? 'DRIFT ALERT' : status.driftStatus}
          </Lozenge>
          <PreviewModePill isPreview={api.isPreviewMode} />
        </div>
        {api.isPreviewMode && (
          <Button size="compact" appearance="subtle" onClick={toggleColorMode}>
            {colorMode === 'dark' ? 'Light' : 'Dark'}
          </Button>
        )}
      </header>

      {error && <SectionMessage appearance="error" title={error} />}
      {notice && <SectionMessage appearance="success" title={notice} />}

      <SopDriftBadge
        sopCode={status.sopCode}
        sopTitle={status.sopTitle}
        baselineVersion={status.baselineVersion}
        baselineSha256={status.baselineSha256}
        latestVersion={status.latestVersion}
        latestSha256={status.latestSha256}
        driftStatus={status.driftStatus}
        lastCheckedAtUtc={status.lastCheckedAtUtc}
        busy={busy}
        onVerify={handleVerify}
        onRebaseline={handleRebaseline}
      />

      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-text-subtlest)]">
          Linked CAPA Impact ({status.linkedCapas.length})
        </div>
        <div className="overflow-x-auto rounded-[6px] border border-[var(--ds-border)]">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead>
              <tr className="bg-[var(--ds-surface-sunken)] text-[10px] uppercase tracking-wide text-[var(--ds-text-subtlest)]">
                <th className="border-b border-[var(--ds-border)] px-2.5 py-1.5">CAPA</th>
                <th className="border-b border-[var(--ds-border)] px-2.5 py-1.5">Title</th>
                <th className="border-b border-[var(--ds-border)] px-2.5 py-1.5">State</th>
                <th className="border-b border-[var(--ds-border)] px-2.5 py-1.5">Framework</th>
                <th className="border-b border-[var(--ds-border)] px-2.5 py-1.5">Impact</th>
              </tr>
            </thead>
            <tbody>
              {status.linkedCapas.map((capa) => (
                <tr key={capa.capaKey} className="bg-[var(--ds-surface)]">
                  <td className="border-b border-[var(--ds-border)] px-2.5 py-1.5 font-mono font-bold">
                    {capa.jiraIssueKey && isForge ? (
                      <button
                        type="button"
                        onClick={() => void handleOpenIssue(capa.jiraIssueKey)}
                        className="cursor-pointer border-0 bg-transparent p-0 font-mono font-bold text-[var(--ds-link)] hover:underline"
                      >
                        {capa.capaKey}
                      </button>
                    ) : (
                      capa.capaKey
                    )}
                  </td>
                  <td className="border-b border-[var(--ds-border)] px-2.5 py-1.5 text-[var(--ds-text)]">
                    {capa.title}
                  </td>
                  <td className="border-b border-[var(--ds-border)] px-2.5 py-1.5">
                    <Lozenge appearance="default">{FSM_LABELS[capa.fsmState]}</Lozenge>
                  </td>
                  <td className="border-b border-[var(--ds-border)] px-2.5 py-1.5 text-[11px] text-[var(--ds-text-subtle)]">
                    {POLICY_PACK_LABELS[capa.policyPackId]}
                  </td>
                  <td className="border-b border-[var(--ds-border)] px-2.5 py-1.5">
                    <Lozenge appearance={capa.blockedByDrift ? 'removed' : 'success'} isBold={capa.blockedByDrift}>
                      {capa.blockedByDrift ? 'Gate Blocked' : 'Clear'}
                    </Lozenge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
