import React, { useCallback, useEffect, useState } from 'react';
import { rovo } from '@forge/bridge';
import type { CapaDetail, FaultTreeNode } from '../../types/contracts';
import { useForgeTheme } from '../../hooks/useForgeTheme';
import { useForgeContext } from '../../hooks/useForgeContext';
import { useForgeApi } from '../../hooks/useForgeApi';
import { POLICY_PACK_LABELS, shortHash } from '../../lib/format';
import {
  BrandMark,
  Button,
  Lozenge,
  PreviewModePill,
  SectionMessage,
} from '../../components/AdsPrimitives';
import { CapaStepper } from '../../components/CapaStepper';
import { FaultTreeEditor } from '../../components/FaultTreeEditor';
import { FmeaCalculator } from '../../components/FmeaCalculator';
import { SopDriftBadge } from '../../components/SopDriftBadge';

type SectionTab = 'violations' | 'fault-tree' | 'fmea' | 'sops';

export function App() {
  const { colorMode, toggleColorMode } = useForgeTheme();
  const { context, isForge, loading: ctxLoading } = useForgeContext();
  const api = useForgeApi(isForge);

  const issueKey = (context?.extension as { issue?: { key?: string } } | undefined)?.issue?.key;
  const [detail, setDetail] = useState<CapaDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<SectionTab>('violations');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getCapaDetail(issueKey);
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load CAPA gate status.');
    } finally {
      setLoading(false);
    }
  }, [api, issueKey]);

  useEffect(() => {
    if (!ctxLoading) {
      void load();
    }
  }, [ctxLoading, load]);

  const handleReevaluate = async () => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const gate = await api.evaluateCapaGate(detail.capa.capaKey);
      setDetail({ ...detail, gateEvaluation: gate });
      setNotice(
        gate.allowed
          ? `Gate passed for ${gate.capaKey} (${gate.fromState} → ${gate.toState}).`
          : `${gate.violations.length} deterministic violation(s) still blocking transition.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gate evaluation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveFaultTree = async (nodes: FaultTreeNode[]) => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.saveFaultTreeNodes({
        capaKey: detail.capa.capaKey,
        nodes: nodes.map((n) => ({
          id: n.id.startsWith('ft-draft-') ? undefined : n.id,
          parentNodeId: n.parentNodeId,
          nodeCode: n.nodeCode,
          nodeCategory: n.nodeCategory,
          label: n.label,
          isActionable: n.isActionable,
          linkedTaskKey: n.linkedTaskKey,
        })),
      });
      setDetail(updated);
      setNotice('Fault-Tree DAG saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Fault-Tree.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveFmea = async (payload: {
    phase: 'INITIAL' | 'RESIDUAL';
    failureModeCode: string;
    severity: number;
    occurrence: number;
    detectability: number;
    rationale: string;
  }) => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.saveFmeaAssessment({
        capaKey: detail.capa.capaKey,
        ...payload,
      });
      setDetail(updated);
      setNotice(`${payload.phase} FMEA saved (RPN ${payload.severity * payload.occurrence * payload.detectability}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save FMEA assessment.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifySop = async (pageId: string) => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.verifySopDrift(detail.capa.capaKey, pageId);
      if ('capa' in res) setDetail(res);
      setNotice('Confluence SOP SHA-256 baseline re-verified.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SOP verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRebaselineSop = async (pageId: string) => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.rebaselineSop(pageId, detail.capa.capaKey);
      if ('capa' in res) setDetail(res);
      setNotice('SOP SHA-256 baseline pinned to latest Confluence version.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SOP re-baseline failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAskRovo = async () => {
    const prompt = detail
      ? `Investigate ${detail.capa.capaKey} (${detail.capa.title}) under ${POLICY_PACK_LABELS[detail.capa.policyPackId]}. Explain the ${detail.gateEvaluation.violations.length} blocking violation(s) and recommend systemic Fault-Tree nodes.`
      : 'Summarize active CapaLattice policy blockers and next remediation steps.';
    if (!isForge) {
      setNotice('Local Preview Mode: Rovo QA Investigator opens natively inside Jira Cloud.');
      return;
    }
    try {
      await rovo.open({
        type: 'forge',
        agentKey: 'capalattice-qa-investigator',
        agentName: 'CapaLattice QA Investigator',
        prompt,
      });
    } catch {
      try {
        await rovo.open({ type: 'default', prompt });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Rovo is unavailable on this site.');
      }
    }
  };

  if (loading) {
    return (
      <div className="p-4 text-[13px] text-[var(--ds-text-subtle)]">
        Loading CapaLattice Gate…
      </div>
    );
  }

  if (error && !detail) {
    return (
      <div className="p-4">
        <SectionMessage
          appearance="error"
          title="Unable to load CapaLattice Issue Panel"
          actions={
            <Button size="compact" onClick={() => void load()}>
              Retry
            </Button>
          }
        >
          {error}
        </SectionMessage>
      </div>
    );
  }

  if (!detail) return null;

  const { capa, gateEvaluation, faultTree, fmeaAssessments, sopSnapshots, aiProvenance, integrity } =
    detail;
  const blocked = !gateEvaluation.allowed;
  const initialFmea = fmeaAssessments.find((f) => f.phase === 'INITIAL');
  const residualFmea = fmeaAssessments.find((f) => f.phase === 'RESIDUAL');

  return (
    <div className="min-h-screen bg-[var(--ds-surface)] text-[var(--ds-text)] p-3 sm:p-4 space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ds-border)] pb-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <BrandMark size={24} />
          <h1 className="m-0 text-[16px] font-bold leading-5 text-[var(--ds-text)]">
            CapaLattice Gate: <span className="font-mono">{capa.capaKey}</span>
          </h1>
          <Lozenge appearance={blocked ? 'removed' : 'success'} isBold>
            {blocked ? 'Transition Blocked' : 'Gate Passed'}
          </Lozenge>
          <Lozenge appearance="inprogress">{POLICY_PACK_LABELS[capa.policyPackId]}</Lozenge>
          <PreviewModePill isPreview={api.isPreviewMode} />
        </div>
        {api.isPreviewMode && (
          <Button size="compact" appearance="subtle" onClick={toggleColorMode}>
            {colorMode === 'dark' ? 'Light' : 'Dark'}
          </Button>
        )}
      </header>

      <section className="rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-surface-sunken)] p-3">
        <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-text-subtlest)]">
          <span>7-State CAPA FSM</span>
          <span className="font-mono">{capa.jiraIssueKey ?? capa.capaKey}</span>
        </div>
        <CapaStepper currentState={capa.fsmState} blocked={blocked} compact />
      </section>

      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-surface-raised)] p-2.5 ads-raised">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ds-text-subtlest)]">
            Initial FMEA RPN
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              className={`font-mono text-[22px] font-bold leading-none tabular-nums ${
                capa.initialRpn >= 250 ? 'text-[var(--ds-text-danger)]' : 'text-[var(--ds-text)]'
              }`}
            >
              {capa.initialRpn}
            </span>
            {initialFmea && (
              <span className="text-[10px] text-[var(--ds-text-subtlest)] tabular-nums">
                {initialFmea.severity}·{initialFmea.occurrence}·{initialFmea.detectability}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-surface-raised)] p-2.5 ads-raised">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ds-text-subtlest)]">
            Fault-Tree Depth
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              className={`font-mono text-[22px] font-bold leading-none tabular-nums ${
                gateEvaluation.faultTreeDepth >= 2
                  ? 'text-[var(--ds-text-success)]'
                  : 'text-[var(--ds-text-warning)]'
              }`}
            >
              {gateEvaluation.faultTreeDepth}
            </span>
            <span className="text-[10px] text-[var(--ds-text-subtlest)]">/ min 2 systemic</span>
          </div>
        </div>

        <div className="rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-surface-raised)] p-2.5 ads-raised">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ds-text-subtlest)]">
            SOP Drift Status
          </div>
          <div
            className={`mt-1.5 text-[14px] font-bold leading-none ${
              gateEvaluation.sopDriftCount > 0
                ? 'text-[var(--ds-text-warning)]'
                : 'text-[var(--ds-text-success)]'
            }`}
          >
            {gateEvaluation.sopDriftCount > 0
              ? `${gateEvaluation.sopDriftCount} DRIFTED`
              : 'ALL SYNCED'}
          </div>
          <div className="mt-1 text-[10px] text-[var(--ds-text-subtlest)]">
            {sopSnapshots.length} pinned SOP(s)
          </div>
        </div>

        <div className="rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-surface-raised)] p-2.5 ads-raised">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ds-text-subtlest)]">
            Audit Ledger Chain
          </div>
          <div
            className={`mt-1.5 text-[14px] font-bold leading-none ${
              integrity.chainValid
                ? 'text-[var(--ds-text-success)]'
                : 'text-[var(--ds-text-danger)]'
            }`}
          >
            {integrity.chainValid ? 'SHA-256 OK' : 'TAMPERED'}
          </div>
          <div className="mt-1 font-mono text-[10px] text-[var(--ds-text-subtlest)]">
            seq #{integrity.entryCount} · {shortHash(integrity.headHash, 6, 4)}
          </div>
        </div>
      </section>

      {error && (
        <SectionMessage appearance="error" title="Action failed" onDismiss={() => setError(null)}>
          {error}
        </SectionMessage>
      )}
      {notice && (
        <SectionMessage appearance="information" title={notice} onDismiss={() => setNotice(null)} />
      )}

      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--ds-border)]">
        {[
          { id: 'violations' as const, label: `Violations (${gateEvaluation.violations.length})` },
          { id: 'fault-tree' as const, label: `Fault-Tree (${faultTree.length})` },
          { id: 'fmea' as const, label: 'FMEA S×O×D' },
          { id: 'sops' as const, label: `SOPs & AI (${sopSnapshots.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            data-testid={`issue-tab-${tab.id}`}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`-mb-px border-b-2 px-3 py-1.5 text-[12px] font-semibold cursor-pointer transition-colors ${
              activeTab === tab.id
                ? 'border-[var(--ds-link)] text-[var(--ds-link)]'
                : 'border-transparent text-[var(--ds-text-subtle)] hover:text-[var(--ds-text)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'violations' && (
        <div className="space-y-2">
          {gateEvaluation.violations.length === 0 ? (
            <SectionMessage appearance="success" title="All deterministic policy checks passed">
              SoD verified ({gateEvaluation.sodSatisfied ? 'OK' : 'Pending'}), Fault-Tree depth {gateEvaluation.faultTreeDepth}, zero SOP drift.
            </SectionMessage>
          ) : (
            <div className="space-y-2">
              {gateEvaluation.violations.map((v) => (
                <div
                  key={v.code}
                  className="rounded-[6px] border border-[var(--ds-background-danger-bold)]/50 bg-[var(--ds-background-danger)] p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Lozenge appearance={v.severity === 'BLOCK' ? 'removed' : 'moved'} isBold>
                      {v.code}
                    </Lozenge>
                    <Lozenge appearance="default">{v.clause}</Lozenge>
                  </div>
                  <p className="mt-1.5 mb-0 text-[12px] text-[var(--ds-text)]">{v.message}</p>
                  <p className="mt-1 mb-0 text-[11px] font-medium text-[var(--ds-text-subtle)]">
                    Fix: {v.remediation}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
            <Lozenge appearance={gateEvaluation.aiProvenanceVerified ? 'new' : 'removed'}>
              AI Provenance: {gateEvaluation.aiProvenanceVerified ? 'Verified' : 'Missing'}
            </Lozenge>
            <Lozenge appearance={gateEvaluation.sodSatisfied ? 'success' : 'removed'}>
              Part 11 SoD: {gateEvaluation.sodSatisfied ? 'Independent' : 'Violation'}
            </Lozenge>
            <Lozenge appearance="default">
              VoE Elapsed: {gateEvaluation.voeElapsedDays}d / {capa.voeMinWindowDays}d
            </Lozenge>
          </div>
        </div>
      )}

      {activeTab === 'fault-tree' && (
        <FaultTreeEditor
          nodes={faultTree}
          capaId={capa.id}
          saving={busy}
          onSave={handleSaveFaultTree}
        />
      )}

      {activeTab === 'fmea' && (
        <FmeaCalculator
          initialAssessment={initialFmea}
          residualAssessment={residualFmea}
          saving={busy}
          onSave={handleSaveFmea}
        />
      )}

      {activeTab === 'sops' && (
        <div className="space-y-3">
          {sopSnapshots.map((sop) => (
            <SopDriftBadge
              key={sop.id}
              sopCode={sop.sopCode}
              sopTitle={sop.sopTitle}
              baselineVersion={sop.baselineVersion}
              baselineSha256={sop.baselineSha256}
              latestVersion={sop.latestVersion}
              latestSha256={sop.latestSha256}
              driftStatus={sop.driftStatus}
              lastCheckedAtUtc={sop.lastCheckedAtUtc}
              busy={busy}
              onVerify={() => handleVerifySop(sop.confluencePageId)}
              onRebaseline={() => handleRebaselineSop(sop.confluencePageId)}
            />
          ))}

          <div className="rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-surface-sunken)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[var(--ds-text)]">
                AI-Coding Provenance ({aiProvenance.length})
              </span>
              <Lozenge appearance={gateEvaluation.aiProvenanceVerified ? 'new' : 'moved'}>
                {gateEvaluation.aiProvenanceVerified ? 'Attested' : 'Action Needed'}
              </Lozenge>
            </div>
            {aiProvenance.length === 0 ? (
              <p className="mt-1 mb-0 text-[11px] text-[var(--ds-text-subtle)]">
                {capa.aiAssisted
                  ? 'AI-assisted change flagged: submit prompt digest and passing test attestation via rovo:mcp.'
                  : 'No AI-assisted code edits recorded on this CAPA.'}
              </p>
            ) : (
              <ul className="mt-2 mb-0 space-y-1.5 pl-0 list-none text-[11px]">
                {aiProvenance.map((att) => (
                  <li
                    key={att.id}
                    className="rounded-[4px] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-2"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <strong>{att.agentName}</strong>
                      <span className="font-mono text-[var(--ds-text-subtlest)]">{att.modelId}</span>
                      <Lozenge appearance={att.testsPassed ? 'success' : 'removed'}>
                        {att.testsPassed ? 'Tests Passed' : 'Tests Failed'}
                      </Lozenge>
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-[var(--ds-text-subtlest)]">
                      Prompt digest: {shortHash(att.promptDigestSha256, 12, 8)} · {att.filesTouched.length} file(s)
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ds-border)] pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button appearance="primary" size="compact" onClick={() => void handleAskRovo()}>
            Ask Rovo QA Investigator
          </Button>
          <Button data-testid="btn-reevaluate-gate" size="compact" disabled={busy} onClick={() => void handleReevaluate()}>
            {busy ? 'Checking…' : 'Re-evaluate Gate'}
          </Button>
        </div>
        <span className="text-[11px] text-[var(--ds-text-subtlest)]">
          Runs on Atlassian · Forge SQL (Zero Egress)
        </span>
      </footer>
    </div>
  );
}
