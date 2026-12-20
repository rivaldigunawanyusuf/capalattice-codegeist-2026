import {
  GENESIS_PREV_HASH,
  canonicalizeJson,
  evaluateCapaGate,
  sha256HexSync,
  verifyAuditLedgerChain,
  type EvidencePacket,
} from '@capalattice/domain-rules';
import type { CapaRepository } from '../db/repositories';

export interface BuiltEvidencePacketResult {
  packet: EvidencePacket;
  packetDigestSha256: string;
  markdown: string;
  html: string;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderMarkdownPacket(packet: EvidencePacket, packetDigestSha256: string): string {
  const lines: string[] = [
    `# CapaLattice Audit Evidence Packet: ${packet.capa.capaKey}`,
    '',
    `- **Schema Version:** ${packet.schemaVersion}`,
    `- **Exported (UTC):** ${packet.exportedAtUtc}`,
    `- **Packet Digest (SHA-256):** \`${packetDigestSha256}\``,
    `- **Title:** ${packet.capa.title}`,
    `- **Policy Pack:** \`${packet.policyPackId}\``,
    `- **Lifecycle State:** \`${packet.capa.fsmState}\``,
    `- **Safety Class:** \`${packet.capa.safetyClass}\``,
    `- **Component:** \`${packet.capa.componentKey}\``,
    `- **RPN:** Initial ${packet.capa.initialRpn} → Residual ${packet.capa.residualRpn ?? 'N/A'}`,
    `- **Ledger Integrity:** ${packet.integrity.chainValid ? 'VALID' : 'BROKEN'} (${packet.integrity.entryCount} entries, head \`${packet.integrity.headHash}\`)`,
    '',
    '## Gate Evaluation',
    '',
    `- **Allowed:** ${packet.latestGateEvaluation.allowed ? 'YES' : 'NO (BLOCKED)'}`,
    `- **Fault-Tree Depth:** ${packet.latestGateEvaluation.faultTreeDepth}`,
    `- **Systemic Node Present:** ${packet.latestGateEvaluation.hasSystemicNode ? 'Yes' : 'No'}`,
    `- **Cycle Detected:** ${packet.latestGateEvaluation.hasCycle ? 'Yes' : 'No'}`,
    `- **SOP Drift Count:** ${packet.latestGateEvaluation.sopDriftCount}`,
    `- **AI Provenance Verified:** ${packet.latestGateEvaluation.aiProvenanceVerified ? 'Yes' : 'No'}`,
    `- **Segregation of Duties:** ${packet.latestGateEvaluation.sodSatisfied ? 'Satisfied' : 'Violated'}`,
    `- **VoE Elapsed Days:** ${packet.latestGateEvaluation.voeElapsedDays}`,
    '',
  ];

  if (packet.latestGateEvaluation.violations.length > 0) {
    lines.push('### Policy Violations', '');
    lines.push('| Code | Severity | Clause | Message |', '| --- | --- | --- | --- |');
    for (const v of packet.latestGateEvaluation.violations) {
      lines.push(`| \`${v.code}\` | ${v.severity} | ${v.clause} | ${v.message} |`);
    }
    lines.push('');
  }

  lines.push('## Fault-Tree Nodes', '');
  if (packet.faultTree.length === 0) {
    lines.push('_None recorded._', '');
  } else {
    lines.push('| Code | Category | Label | Parent |', '| --- | --- | --- | --- |');
    for (const node of packet.faultTree) {
      lines.push(
        `| \`${node.nodeCode}\` | ${node.nodeCategory} | ${node.label} | ${node.parentNodeId ?? 'ROOT'} |`,
      );
    }
    lines.push('');
  }

  lines.push('## SOP Snapshots', '');
  if (packet.sopSnapshots.length === 0) {
    lines.push('_None linked._', '');
  } else {
    lines.push('| SOP Code | Title | Baseline v | Latest v | Status |', '| --- | --- | --- | --- | --- |');
    for (const sop of packet.sopSnapshots) {
      lines.push(
        `| \`${sop.sopCode}\` | ${sop.sopTitle} | v${sop.baselineVersion} | v${sop.latestVersion} | ${sop.driftStatus} |`,
      );
    }
    lines.push('');
  }

  lines.push('## AI Provenance Attestations', '');
  if (packet.aiProvenance.length === 0) {
    lines.push('_None recorded._', '');
  } else {
    lines.push('| Agent | Model | Tests Passed | Prompt Digest |', '| --- | --- | --- | --- |');
    for (const att of packet.aiProvenance) {
      lines.push(
        `| ${att.agentName} | \`${att.modelId}\` | ${att.testsPassed ? 'Yes' : 'No'} | \`${att.promptDigestSha256.slice(0, 16)}...\` |`,
      );
    }
    lines.push('');
  }

  lines.push('## Hash-Chained Audit Ledger', '');
  if (packet.auditLedger.length === 0) {
    lines.push('_No ledger entries._', '');
  } else {
    lines.push('| Seq | Event | Actor | Recorded (UTC) | Entry Hash |', '| --- | --- | --- | --- | --- |');
    for (const entry of packet.auditLedger) {
      lines.push(
        `| ${entry.seq} | \`${entry.eventType}\` | ${entry.actorAccountId} | ${entry.recordedAtUtc} | \`${entry.entryHash.slice(0, 16)}...\` |`,
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

function renderHtmlPacket(packet: EvidencePacket, packetDigestSha256: string): string {
  const violationRows = packet.latestGateEvaluation.violations
    .map(
      (v) =>
        `<tr><td><code>${escapeHtml(v.code)}</code></td><td>${escapeHtml(v.severity)}</td><td>${escapeHtml(v.clause)}</td><td>${escapeHtml(v.message)}</td></tr>`,
    )
    .join('');

  const faultTreeRows = packet.faultTree
    .map(
      (n) =>
        `<tr><td><code>${escapeHtml(n.nodeCode)}</code></td><td>${escapeHtml(n.nodeCategory)}</td><td>${escapeHtml(n.label)}</td><td>${escapeHtml(n.parentNodeId ?? 'ROOT')}</td></tr>`,
    )
    .join('');

  const sopRows = packet.sopSnapshots
    .map(
      (s) =>
        `<tr><td><code>${escapeHtml(s.sopCode)}</code></td><td>${escapeHtml(s.sopTitle)}</td><td>v${s.baselineVersion}</td><td>v${s.latestVersion}</td><td>${escapeHtml(s.driftStatus)}</td></tr>`,
    )
    .join('');

  const ledgerRows = packet.auditLedger
    .map(
      (e) =>
        `<tr><td>${e.seq}</td><td><code>${escapeHtml(e.eventType)}</code></td><td>${escapeHtml(e.actorAccountId)}</td><td>${escapeHtml(e.recordedAtUtc)}</td><td><code>${escapeHtml(e.entryHash.slice(0, 16))}...</code></td></tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>CapaLattice Evidence Packet: ${escapeHtml(packet.capa.capaKey)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #172b4d; margin: 24px; line-height: 1.45; }
    h1, h2 { margin-top: 24px; margin-bottom: 8px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #dfe1e6; padding: 8px; text-align: left; font-size: 13px; }
    th { background: #f4f5f7; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    .meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 16px; font-size: 13px; }
  </style>
</head>
<body>
  <h1>CapaLattice Audit Evidence Packet: ${escapeHtml(packet.capa.capaKey)}</h1>
  <div class="meta">
    <div><strong>Title:</strong> ${escapeHtml(packet.capa.title)}</div>
    <div><strong>State:</strong> <code>${escapeHtml(packet.capa.fsmState)}</code></div>
    <div><strong>Policy Pack:</strong> <code>${escapeHtml(packet.policyPackId)}</code></div>
    <div><strong>Safety Class:</strong> <code>${escapeHtml(packet.capa.safetyClass)}</code></div>
    <div><strong>Exported (UTC):</strong> ${escapeHtml(packet.exportedAtUtc)}</div>
    <div><strong>Integrity:</strong> ${packet.integrity.chainValid ? 'VALID' : 'BROKEN'} (${packet.integrity.entryCount} entries)</div>
    <div><strong>Packet Digest (SHA-256):</strong> <code>${escapeHtml(packetDigestSha256)}</code></div>
    <div><strong>Gate Allowed:</strong> ${packet.latestGateEvaluation.allowed ? 'YES' : 'NO (BLOCKED)'}</div>
  </div>
  <h2>Policy Violations</h2>
  ${violationRows ? `<table><thead><tr><th>Code</th><th>Severity</th><th>Clause</th><th>Message</th></tr></thead><tbody>${violationRows}</tbody></table>` : '<p>None.</p>'}
  <h2>Fault-Tree Nodes</h2>
  ${faultTreeRows ? `<table><thead><tr><th>Code</th><th>Category</th><th>Label</th><th>Parent</th></tr></thead><tbody>${faultTreeRows}</tbody></table>` : '<p>None recorded.</p>'}
  <h2>SOP Snapshots</h2>
  ${sopRows ? `<table><thead><tr><th>Code</th><th>Title</th><th>Baseline</th><th>Latest</th><th>Status</th></tr></thead><tbody>${sopRows}</tbody></table>` : '<p>None linked.</p>'}
  <h2>Hash-Chained Audit Ledger</h2>
  ${ledgerRows ? `<table><thead><tr><th>Seq</th><th>Event</th><th>Actor</th><th>Recorded (UTC)</th><th>Entry Hash</th></tr></thead><tbody>${ledgerRows}</tbody></table>` : '<p>No ledger entries.</p>'}
</body>
</html>`;
}

export async function buildEvidencePacket(
  repo: CapaRepository,
  capaKey: string,
  nowIsoUtc: string = new Date().toISOString(),
): Promise<BuiltEvidencePacketResult> {
  const capa = await repo.getCapaByKey(capaKey);
  if (!capa) {
    throw new Error(`CAPA record not found for key: ${capaKey}`);
  }

  const [faultTree, fmeaAssessments, sopSnapshots, aiProvenance, auditLedger, recurrenceEvents] =
    await Promise.all([
      repo.listFaultTreeNodes(capa.id),
      repo.listFmeaAssessments(capa.id),
      repo.listSopSnapshots(capa.id),
      repo.listAiProvenance(capa.id),
      repo.listAuditLedger(capa.id),
      repo.listNonconformanceEvents(),
    ]);

  const latestGateEvaluation = evaluateCapaGate({
    capa,
    toState: 'CLOSED',
    faultTreeNodes: faultTree,
    fmeaAssessments,
    sopSnapshots,
    aiProvenance,
    recurrenceEvents,
    evaluatedAtUtc: nowIsoUtc,
  });

  const integrity = verifyAuditLedgerChain(
    capa.capaKey,
    auditLedger,
    GENESIS_PREV_HASH,
    nowIsoUtc,
  );

  const packet: EvidencePacket = {
    schemaVersion: '1.0.0',
    exportedAtUtc: nowIsoUtc,
    capa,
    policyPackId: capa.policyPackId,
    faultTree,
    fmeaAssessments,
    sopSnapshots,
    aiProvenance,
    latestGateEvaluation,
    auditLedger,
    integrity,
  };

  const packetDigestSha256 = sha256HexSync(canonicalizeJson(packet));
  const markdown = renderMarkdownPacket(packet, packetDigestSha256);
  const html = renderHtmlPacket(packet, packetDigestSha256);

  return {
    packet,
    packetDigestSha256,
    markdown,
    html,
  };
}
