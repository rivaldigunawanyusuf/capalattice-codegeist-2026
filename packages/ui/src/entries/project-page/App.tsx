import React, { useCallback, useEffect, useState } from 'react';
import type { DashboardSummary, EvidenceLatticeResponse } from '../../types/contracts';
import { useForgeTheme } from '../../hooks/useForgeTheme';
import { useForgeContext } from '../../hooks/useForgeContext';
import { useForgeApi } from '../../hooks/useForgeApi';
import {
  downloadJsonFile,
  formatUtcDate,
  FSM_LABELS,
  POLICY_PACK_LABELS,
  riskBandAppearance,
  shortHash,
} from '../../lib/format';
import {
  Badge,
  BrandMark,
  Button,
  Card,
  Lozenge,
  PreviewModePill,
  SectionMessage,
} from '../../components/AdsPrimitives';
import { EvidenceLatticeSvg } from '../../components/EvidenceLatticeSvg';
import { AuditChainVerifier } from '../../components/AuditChainVerifier';
import { SandboxSeederConsole } from '../../components/SandboxSeederConsole';

type ProjectTab = 'lattice' | 'recurrence' | 'ledger' | 'policy';

export function App() {
  const { colorMode, toggleColorMode } = useForgeTheme();
  const { context, isForge, loading: ctxLoading } = useForgeContext();
  const api = useForgeApi(isForge);

  const projectKey = (context?.extension as { project?: { key?: string } } | undefined)?.project?.key;
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [activeTab, setActiveTab] = useState<ProjectTab>('lattice');
  const [selectedCapaKey, setSelectedCapaKey] = useState<string>('CAPA-101');
  const [activeLattice, setActiveLattice] = useState<EvidenceLatticeResponse | null>(null);
  const [verifierSeedJson, setVerifierSeedJson] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getDashboardSummary(projectKey);
      setSummary(data);
      setActiveLattice(data.selectedLattice ?? null);
      if (data.capas.length > 0 && !data.capas.some((c) => c.capaKey === selectedCapaKey)) {
        setSelectedCapaKey(data.capas[0].capaKey);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard summary.');
    } finally {
      setLoading(false);
    }
  }, [api, projectKey, selectedCapaKey]);

  useEffect(() => {
    if (!ctxLoading) {
      void load();
    }
  }, [ctxLoading, load]);

  const handleExportPacket = async () => {
    setBusy(true);
    setError(null);
    try {
      const packet = await api.exportAuditPacket(selectedCapaKey);
      const json = JSON.stringify(packet, null, 2);
      setVerifierSeedJson(json);
      downloadJsonFile(`capalattice-evidence-${packet.capa.capaKey}.json`, packet);
      setNotice(`Exported signed EvidencePacket for ${packet.capa.capaKey}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadPacketIntoVerifier = async () => {
    setBusy(true);
    setError(null);
    try {
      const packet = await api.exportAuditPacket(selectedCapaKey);
      setVerifierSeedJson(JSON.stringify(packet, null, 2));
      setActiveTab('ledger');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load audit packet.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyChainServer = async () => {
    setBusy(true);
    setError(null);
    try {
      const report = await api.verifyAuditChain(selectedCapaKey);
      setNotice(
        report.chainValid
          ? `SHA-256 chain intact for ${report.capaKey} (${report.entryCount} entries, head ${shortHash(report.headHash, 8, 6)}).`
          : `Chain tamper detected at seq #${report.brokenAtSeq} on ${report.capaKey}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chain verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePromoteCluster = async (clusterKey: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.promoteClusterToCapa(clusterKey);
      setNotice(res.message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Escalation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSeed = async (options: { createLiveArtifacts: boolean }) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.seedSandbox(options);
      setNotice(res.message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sandbox seeding failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.resetSandbox();
      setNotice(res.message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sandbox reset failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectCapa = async (capaKey: string) => {
    setSelectedCapaKey(capaKey);
    try {
      const detail = await api.getCapaDetail(capaKey);
      const linkedEvents = (summary?.nonconformances ?? []).filter(
        (ev) => ev.linkedCapaId === detail.capa.id
      );
      const nodes: EvidenceLatticeResponse['nodes'] = [
        ...linkedEvents.slice(0, 2).map((ev) => ({
          id: `ev-${ev.id}`,
          type: 'JSM_COMPLAINT',
          key: ev.eventKey,
          label: ev.summary,
          status: 'ACTIVE',
        })),
        {
          id: `capa-${detail.capa.id}`,
          type: 'CAPA',
          key: detail.capa.capaKey,
          label: `RPN ${detail.capa.initialRpn} · ${FSM_LABELS[detail.capa.fsmState]}`,
          status: detail.gateEvaluation.allowed ? 'PASSED' : 'BLOCKED',
        },
        ...detail.faultTree.slice(1, 2).map((ft) => ({
          id: `ft-${ft.id}`,
          type: 'FAULT_TREE',
          key: `${ft.nodeCode} (d=${detail.gateEvaluation.faultTreeDepth})`,
          label: ft.label,
          status: detail.gateEvaluation.hasSystemicNode ? 'SYNCED' : 'BLOCKED',
        })),
        ...detail.sopSnapshots.slice(0, 1).map((sop) => ({
          id: `sop-${sop.id}`,
          type: 'CONFLUENCE_SOP',
          key: sop.sopCode,
          label: `v${sop.baselineVersion} → v${sop.latestVersion} ${sop.driftStatus}`,
          status: sop.driftStatus,
        })),
        ...(detail.aiProvenance.length > 0
          ? [
              {
                id: `ai-${detail.capa.id}`,
                type: 'AI_PROVENANCE',
                key: detail.aiProvenance[0].agentName,
                label: detail.aiProvenance[0].testsPassed ? 'Tests passed & attested' : 'Verification pending',
                status: detail.aiProvenance[0].testsPassed ? 'SYNCED' : 'PENDING_REVIEW',
              },
            ]
          : []),
      ];
      const capaNodeId = `capa-${detail.capa.id}`;
      const edges: EvidenceLatticeResponse['edges'] = [
        ...linkedEvents.slice(0, 2).map((ev) => ({
          source: `ev-${ev.id}`,
          target: capaNodeId,
          label: 'intake',
        })),
        ...nodes
          .filter((n) => n.type !== 'JSM_COMPLAINT' && n.type !== 'CAPA')
          .map((n) => ({
            source: capaNodeId,
            target: n.id,
            label: n.type.toLowerCase(),
            alert: n.status === 'BLOCKED' || n.status === 'DRIFT_DETECTED',
          })),
      ];
      setActiveLattice({
        capa: detail.capa,
        discoveryMode: detail.discoveryMode,
        nodes,
        edges,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load CAPA lattice.');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--ds-surface)] p-6 text-[13px] text-[var(--ds-text-subtle)]">
        Loading CapaLattice Evidence Lattice…
      </div>
    );
  }

  if (error && !summary) {
    return (
      <div className="min-h-screen bg-[var(--ds-surface)] p-6">
        <SectionMessage
          appearance="error"
          title="Unable to load CapaLattice Project Page"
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

  if (!summary) return null;

  const isEmpty = summary.isEmpty || summary.capas.length === 0;
  const escalationClusters = summary.recurrenceClusters.filter((c) => c.escalationRequired);

  const tabs: Array<{ id: ProjectTab; label: string; badge?: number; badgeType?: 'important' | 'default' }> = [
    { id: 'lattice', label: 'Evidence Lattice' },
    {
      id: 'recurrence',
      label: 'Recurrence & FMEA',
      badge: escalationClusters.length || undefined,
      badgeType: escalationClusters.length > 0 ? 'important' : 'default',
    },
    { id: 'ledger', label: 'Audit Ledger & Tamper Verifier' },
    { id: 'policy', label: 'Policy Packs & Demo Sandbox' },
  ];

  return (
    <div className="min-h-screen bg-[var(--ds-surface)] text-[var(--ds-text)]">
      <div className="mx-auto max-w-[1280px] space-y-4 p-4 sm:p-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <BrandMark size={28} />
            <h1 className="m-0 text-[20px] font-bold leading-6 text-[var(--ds-text)]">
              CapaLattice: Evidence Lattice &amp; Recurrence Radar
            </h1>
            <Lozenge appearance={summary.discoveryMode === 'teamwork-graph' ? 'inprogress' : 'default'}>
              {summary.discoveryMode === 'teamwork-graph'
                ? 'Teamwork Graph: Connected'
                : summary.discoveryMode === 'rest-sql-fallback'
                  ? 'REST + SQL Fallback'
                  : 'Sandbox Dataset'}
            </Lozenge>
            <Lozenge appearance="success">Runs on Atlassian</Lozenge>
            <PreviewModePill isPreview={api.isPreviewMode} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isEmpty && (
              <Button data-testid="btn-export-packet" size="compact" disabled={busy} onClick={() => void handleExportPacket()}>
                Export Evidence Packet JSON
              </Button>
            )}
            {api.isPreviewMode && (
              <Button size="compact" appearance="subtle" onClick={toggleColorMode}>
                {colorMode === 'dark' ? 'Light' : 'Dark'}
              </Button>
            )}
          </div>
        </header>

        {error && <SectionMessage appearance="error" title={error} onDismiss={() => setError(null)} />}
        {notice && <SectionMessage appearance="information" title={notice} onDismiss={() => setNotice(null)} />}

        {isEmpty ? (
          <SandboxSeederConsole isEmpty busy={busy} onSeed={handleSeed} onReset={handleReset} />
        ) : (
          <>
            <nav
              role="tablist"
              aria-label="CapaLattice workspace sections"
              className="flex flex-wrap gap-1 border-b border-[var(--ds-border)]"
            >
              {tabs.map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    data-testid={`tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveTab(tab.id)}
                    className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] font-semibold cursor-pointer transition-colors ${
                      selected
                        ? 'border-[var(--ds-link)] text-[var(--ds-link)]'
                        : 'border-transparent text-[var(--ds-text-subtle)] hover:text-[var(--ds-text)]'
                    }`}
                  >
                    {tab.label}
                    {tab.badge !== undefined && (
                      <Badge appearance={tab.badgeType}>{tab.badge}</Badge>
                    )}
                  </button>
                );
              })}
            </nav>

            {escalationClusters.length > 0 && activeTab !== 'policy' && (
              <SectionMessage
                appearance="warning"
                title={`Escalation triggered: ${escalationClusters[0].clusterKey}`}
                actions={
                  <Button
                    data-testid="btn-promote-cluster"
                    size="compact"
                    appearance="warning"
                    disabled={busy}
                    onClick={() => void handlePromoteCluster(escalationClusters[0].clusterKey)}
                  >
                    Promote to CAPA
                  </Button>
                }
              >
                {escalationClusters[0].escalationReason} Linked events:{' '}
                <span className="font-mono">{escalationClusters[0].eventKeys.join(', ')}</span>
              </SectionMessage>
            )}

            {activeTab === 'lattice' && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <Card className="p-4 lg:col-span-2 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="m-0 text-[14px] font-semibold text-[var(--ds-text)]">
                      Cross-Product Evidence Lattice
                    </h2>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {summary.capas.map((c) => (
                        <button
                          key={c.capaKey}
                          type="button"
                          onClick={() => void handleSelectCapa(c.capaKey)}
                          className={`rounded-[4px] border px-2 py-0.5 font-mono text-[11px] font-semibold cursor-pointer ${
                            selectedCapaKey === c.capaKey
                              ? 'border-[var(--ds-link)] bg-[var(--ds-background-brand-subtlest)] text-[var(--ds-link)]'
                              : 'border-[var(--ds-border)] bg-[var(--ds-surface-sunken)] text-[var(--ds-text-subtle)]'
                          }`}
                        >
                          {c.capaKey}
                        </button>
                      ))}
                    </div>
                  </div>
                  {activeLattice ?? summary.selectedLattice ? (
                    <EvidenceLatticeSvg lattice={(activeLattice ?? summary.selectedLattice)!} />
                  ) : (
                    <div className="p-6 text-center text-[12px] text-[var(--ds-text-subtlest)]">
                      No lattice graph available yet.
                    </div>
                  )}
                </Card>

                <div className="space-y-4">
                  <Card className="p-4 space-y-2.5">
                    <h2 className="m-0 text-[13px] font-semibold uppercase tracking-wide text-[var(--ds-text-subtlest)]">
                      Active CAPA Portfolio ({summary.capas.length})
                    </h2>
                    <div className="space-y-2">
                      {summary.capas.map((c) => {
                        const isSelected = selectedCapaKey === c.capaKey;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => void handleSelectCapa(c.capaKey)}
                            aria-pressed={isSelected}
                            className={`w-full cursor-pointer rounded-[6px] border p-2.5 text-left transition-colors ${
                              isSelected
                                ? 'border-[var(--ds-link)] bg-[var(--ds-background-brand-subtlest)]'
                                : 'border-[var(--ds-border)] bg-[var(--ds-surface-sunken)] hover:border-[var(--ds-border-bold)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[12px] font-bold text-[var(--ds-text)]">
                                {c.capaKey}
                              </span>
                              <Lozenge appearance={c.fsmState === 'CLOSED' ? 'success' : 'inprogress'}>
                                {FSM_LABELS[c.fsmState]}
                              </Lozenge>
                            </div>
                            <div className="mt-1 text-[12px] text-[var(--ds-text)]">{c.title}</div>
                            <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-[var(--ds-text-subtlest)]">
                              <span>{POLICY_PACK_LABELS[c.policyPackId]}</span>
                              <span className="font-mono tabular-nums">
                                RPN {c.initialRpn}
                                {c.residualRpn !== undefined ? ` → ${c.residualRpn}` : ''}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </Card>

                  <Card className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="m-0 text-[13px] font-semibold uppercase tracking-wide text-[var(--ds-text-subtlest)]">
                        Recent Audit Ledger
                      </h2>
                      <Lozenge appearance={summary.chainValid ? 'success' : 'removed'} isBold>
                        {summary.chainValid ? 'Valid' : 'Alert'}
                      </Lozenge>
                    </div>
                    <div className="space-y-1 font-mono text-[11px]">
                      {summary.recentLedger.slice(0, 5).map((entry) => (
                        <div
                          key={entry.id}
                          className="flex items-center justify-between gap-2 rounded-[4px] bg-[var(--ds-surface-sunken)] px-2 py-1"
                        >
                          <span className="truncate text-[var(--ds-text)]">
                            #{entry.seq} {entry.eventType}
                          </span>
                          <span className="shrink-0 text-[var(--ds-text-success)]">
                            {shortHash(entry.entryHash, 4, 4)} ✓
                          </span>
                        </div>
                      ))}
                    </div>
                    <Button
                      size="compact"
                      appearance="primary"
                      className="w-full"
                      disabled={busy}
                      onClick={() => void handleVerifyChainServer()}
                    >
                      Verify Full Chain Integrity (SHA-256)
                    </Button>
                  </Card>
                </div>
              </div>
            )}

            {activeTab === 'recurrence' && (
              <div className="space-y-4">
                <Card className="p-4 space-y-3">
                  <h2 className="m-0 text-[14px] font-semibold text-[var(--ds-text)]">
                    Recurrence Clusters (Rolling 30d / 90d)
                  </h2>
                  <div className="overflow-x-auto rounded-[6px] border border-[var(--ds-border)]">
                    <table className="w-full border-collapse text-left text-[12px]">
                      <thead>
                        <tr className="bg-[var(--ds-surface-sunken)] text-[10px] uppercase tracking-wide text-[var(--ds-text-subtlest)]">
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">Cluster</th>
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">Component</th>
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">Failure Mode</th>
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">30d / 90d</th>
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">Max Sev</th>
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">Status</th>
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.recurrenceClusters.map((cluster) => (
                          <tr key={cluster.clusterKey}>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2 font-mono font-bold">
                              {cluster.clusterKey}
                            </td>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2 font-mono">
                              {cluster.componentKey}
                            </td>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2 font-mono">
                              {cluster.failureModeCode}
                            </td>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2 tabular-nums">
                              {cluster.count30d} / {cluster.count90d}
                            </td>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2 tabular-nums">
                              {cluster.maxSeverity}
                            </td>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2">
                              <Lozenge appearance={cluster.escalationRequired ? 'moved' : 'success'}>
                                {cluster.escalationRequired ? 'Escalate' : 'Monitor'}
                              </Lozenge>
                            </td>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2">
                              <Button
                                size="compact"
                                appearance={cluster.escalationRequired ? 'warning' : 'default'}
                                disabled={busy}
                                onClick={() => void handlePromoteCluster(cluster.clusterKey)}
                              >
                                Promote
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>

                <Card className="p-4 space-y-3">
                  <h2 className="m-0 text-[14px] font-semibold text-[var(--ds-text)]">
                    FMEA Risk Assessments (Initial vs Residual RPN)
                  </h2>
                  <div className="overflow-x-auto rounded-[6px] border border-[var(--ds-border)]">
                    <table className="w-full border-collapse text-left text-[12px]">
                      <thead>
                        <tr className="bg-[var(--ds-surface-sunken)] text-[10px] uppercase tracking-wide text-[var(--ds-text-subtlest)]">
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">Failure Mode</th>
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">Phase</th>
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">S</th>
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">O</th>
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">D</th>
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">RPN</th>
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">Risk Band</th>
                          <th className="border-b border-[var(--ds-border)] px-3 py-2">Assessed</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.fmeaMatrix.map((row) => (
                          <tr key={row.id}>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2 font-mono font-bold">
                              {row.failureModeCode}
                            </td>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2">
                              <Lozenge appearance={row.phase === 'RESIDUAL' ? 'success' : 'default'}>
                                {row.phase}
                              </Lozenge>
                            </td>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2 tabular-nums">
                              {row.severity}
                            </td>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2 tabular-nums">
                              {row.occurrence}
                            </td>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2 tabular-nums">
                              {row.detectability}
                            </td>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2 font-mono font-bold tabular-nums">
                              {row.rpn}
                            </td>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2">
                              <Lozenge appearance={riskBandAppearance(row.riskBand)} isBold>
                                {row.riskBand}
                              </Lozenge>
                            </td>
                            <td className="border-b border-[var(--ds-border)] px-3 py-2 text-[11px] text-[var(--ds-text-subtlest)]">
                              {formatUtcDate(row.assessedAtUtc)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            )}

            {activeTab === 'ledger' && (
              <div className="space-y-4">
                <Card className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="m-0 text-[14px] font-semibold text-[var(--ds-text)]">
                        In-App SHA-256 Tamper Verifier
                      </h2>
                      <p className="m-0 text-[12px] text-[var(--ds-text-subtle)]">
                        Load a live EvidencePacket or drop any exported JSON file to verify every hash link locally.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button data-testid="btn-load-packet" size="compact" disabled={busy} onClick={() => void handleLoadPacketIntoVerifier()}>
                        Load {selectedCapaKey} Packet
                      </Button>
                      <Button size="compact" appearance="primary" disabled={busy} onClick={() => void handleExportPacket()}>
                        Download JSON
                      </Button>
                    </div>
                  </div>
                  <AuditChainVerifier key={verifierSeedJson.length} initialJson={verifierSeedJson} />
                </Card>
              </div>
            )}

            {activeTab === 'policy' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {summary.policyPacks.map((pack) => (
                    <Card key={pack.id} className="p-4 space-y-2">
                      <Lozenge appearance="inprogress">{pack.id}</Lozenge>
                      <h3 className="m-0 text-[14px] font-bold text-[var(--ds-text)]">{pack.name}</h3>
                      <div className="text-[11px] font-semibold text-[var(--ds-text-subtle)]">
                        {pack.standards}
                      </div>
                      <p className="m-0 text-[12px] text-[var(--ds-text-subtle)]">{pack.summary}</p>
                      <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-[var(--ds-text-subtlest)] tabular-nums">
                        <span>Max Residual RPN: <strong>{pack.defaultMaxResidualRpn}</strong></span>
                        <span>Min Depth: <strong>{pack.minFaultTreeDepth}</strong></span>
                      </div>
                    </Card>
                  ))}
                </div>
                <SandboxSeederConsole busy={busy} onSeed={handleSeed} onReset={handleReset} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
