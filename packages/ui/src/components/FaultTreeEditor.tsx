import React, { useMemo, useState } from 'react';
import type { FaultTreeCategory, FaultTreeNode } from '../types/contracts';
import { FAULT_TREE_CATEGORY_LABELS, SYSTEMIC_CATEGORIES } from '../lib/format';
import { Button, Lozenge, SectionMessage } from './AdsPrimitives';

export interface FaultTreeAnalysis {
  maxDepth: number;
  hasSystemicNode: boolean;
  hasCycle: boolean;
  orphanCodes: string[];
  humanErrorCodes: string[];
  depths: Record<string, number>;
}

const HUMAN_ERROR_PATTERN = /\b(human error|operator error|operator dismissed|careless|forgot|user mistake|inattention)\b/i;

export function analyzeFaultTree(nodes: FaultTreeNode[]): FaultTreeAnalysis {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depths: Record<string, number> = {};
  const orphanCodes: string[] = [];
  const humanErrorCodes: string[] = [];
  let hasCycle = false;
  let maxDepth = 0;
  let hasSystemicNode = false;

  for (const node of nodes) {
    if (SYSTEMIC_CATEGORIES.has(node.nodeCategory)) {
      hasSystemicNode = true;
    }
    if (node.nodeCategory === 'HUMAN_FACTOR' || HUMAN_ERROR_PATTERN.test(node.label)) {
      humanErrorCodes.push(node.nodeCode);
    }
    if (node.parentNodeId && !byId.has(node.parentNodeId)) {
      orphanCodes.push(node.nodeCode);
    }

    const seen = new Set<string>([node.id]);
    let depth = 0;
    let cursor = node.parentNodeId ? byId.get(node.parentNodeId) : undefined;
    while (cursor) {
      if (seen.has(cursor.id)) {
        hasCycle = true;
        break;
      }
      seen.add(cursor.id);
      depth += 1;
      cursor = cursor.parentNodeId ? byId.get(cursor.parentNodeId) : undefined;
    }
    depths[node.id] = depth;
    if (depth > maxDepth) {
      maxDepth = depth;
    }
  }

  return { maxDepth, hasSystemicNode, hasCycle, orphanCodes, humanErrorCodes, depths };
}

export interface FaultTreeEditorProps {
  nodes: FaultTreeNode[];
  capaId: string;
  minDepth?: number;
  saving?: boolean;
  onSave?: (nodes: FaultTreeNode[]) => Promise<void> | void;
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(0, maxLen - 3)).trimEnd()}...`;
}

function FaultTreeDagDiagram({
  nodes,
  analysis,
}: {
  nodes: FaultTreeNode[];
  analysis: FaultTreeAnalysis;
}) {
  const layout = useMemo(() => {
    const nodeW = 216;
    const nodeH = 74;
    const colGap = 28;
    const rowGap = 48;
    const padX = 24;
    const padY = 20;

    const levels = new Map<number, FaultTreeNode[]>();
    for (const node of nodes) {
      const d = Math.min(analysis.depths[node.id] ?? 0, 5);
      const bucket = levels.get(d) ?? [];
      bucket.push(node);
      levels.set(d, bucket);
    }
    const sortedDepths = [...levels.keys()].sort((a, b) => a - b);
    const maxCols = Math.max(1, ...sortedDepths.map((d) => levels.get(d)?.length ?? 0));
    const width = Math.max(540, padX * 2 + maxCols * nodeW + (maxCols - 1) * colGap);
    const height = Math.max(130, padY * 2 + sortedDepths.length * nodeH + Math.max(0, sortedDepths.length - 1) * rowGap);

    const pos = new Map<string, { x: number; y: number }>();
    for (let rIdx = 0; rIdx < sortedDepths.length; rIdx += 1) {
      const d = sortedDepths[rIdx];
      const rowNodes = levels.get(d) ?? [];
      const rowW = rowNodes.length * nodeW + Math.max(0, rowNodes.length - 1) * colGap;
      const startX = (width - rowW) / 2;
      const y = padY + rIdx * (nodeH + rowGap);
      rowNodes.forEach((n, cIdx) => {
        pos.set(n.id, { x: startX + cIdx * (nodeW + colGap), y });
      });
    }

    const edges: Array<{
      id: string;
      d: string;
      tone: 'danger' | 'success' | 'default';
    }> = [];
    for (const node of nodes) {
      if (!node.parentNodeId) continue;
      const parentPos = pos.get(node.parentNodeId);
      const childPos = pos.get(node.id);
      if (!parentPos || !childPos) continue;
      const x1 = parentPos.x + nodeW / 2;
      const y1 = parentPos.y + nodeH;
      const x2 = childPos.x + nodeW / 2;
      const y2 = childPos.y;
      const midY = (y1 + y2) / 2;
      const isHuman = analysis.humanErrorCodes.includes(node.nodeCode);
      const isSystemic = SYSTEMIC_CATEGORIES.has(node.nodeCategory);
      edges.push({
        id: `${node.parentNodeId}->${node.id}`,
        d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2 - 2}`,
        tone: isHuman ? 'danger' : isSystemic ? 'success' : 'default',
      });
    }

    return { width, height, nodeW, nodeH, pos, edges };
  }, [analysis.depths, analysis.humanErrorCodes, nodes]);

  return (
    <div
      data-testid="fault-tree-dag-svg"
      className="overflow-x-auto rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-surface-sunken)] p-2"
    >
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="block w-full min-w-[460px] h-auto"
        role="img"
        aria-label="Interactive Fault-Tree DAG causal diagram"
      >
        <defs>
          <marker id="ft-arrow-default" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
            <polygon points="0 0, 8 3, 0 6" fill="var(--ds-border-bold)" />
          </marker>
          <marker id="ft-arrow-danger" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
            <polygon points="0 0, 8 3, 0 6" fill="var(--ds-background-danger-bold)" />
          </marker>
          <marker id="ft-arrow-success" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
            <polygon points="0 0, 8 3, 0 6" fill="var(--ds-background-success-bold)" />
          </marker>
        </defs>

        {layout.edges.map((edge) => {
          const stroke =
            edge.tone === 'danger'
              ? 'var(--ds-background-danger-bold)'
              : edge.tone === 'success'
                ? 'var(--ds-background-success-bold)'
                : 'var(--ds-border-bold)';
          return (
            <path
              key={edge.id}
              d={edge.d}
              fill="none"
              stroke={stroke}
              strokeWidth={edge.tone === 'default' ? 1.5 : 2}
              strokeDasharray={edge.tone === 'danger' ? '5 3' : undefined}
              markerEnd={`url(#ft-arrow-${edge.tone})`}
            />
          );
        })}

        {nodes.map((node) => {
          const p = layout.pos.get(node.id);
          if (!p) return null;
          const isHuman = analysis.humanErrorCodes.includes(node.nodeCode);
          const isSystemic = SYSTEMIC_CATEGORIES.has(node.nodeCategory);
          const fill = isHuman
            ? 'var(--ds-background-danger)'
            : isSystemic
              ? 'var(--ds-background-success)'
              : 'var(--ds-surface-raised)';
          const stroke = isHuman
            ? 'var(--ds-background-danger-bold)'
            : isSystemic
              ? 'var(--ds-background-success-bold)'
              : 'var(--ds-border-bold)';
          const statusLabel = isHuman ? 'Blocked' : isSystemic ? 'Systemic' : 'Symptom';
          const statusColor = isHuman
            ? 'var(--ds-text-danger)'
            : isSystemic
              ? 'var(--ds-text-success)'
              : 'var(--ds-text-subtlest)';

          return (
            <g key={node.id} transform={`translate(${p.x}, ${p.y})`}>
              <rect
                width={layout.nodeW}
                height={layout.nodeH}
                rx={6}
                fill={fill}
                stroke={stroke}
                strokeWidth={isHuman || isSystemic ? 1.75 : 1.25}
                strokeDasharray={isHuman ? '5 3' : undefined}
              />
              <text
                x={10}
                y={19}
                fontSize={10.5}
                fontWeight={700}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fill="var(--ds-text)"
              >
                {node.nodeCode}
              </text>
              <text
                x={layout.nodeW - 10}
                y={19}
                textAnchor="end"
                fontSize={9.5}
                fontWeight={700}
                fill={statusColor}
              >
                {statusLabel}
              </text>
              <text
                x={10}
                y={35}
                fontSize={9.5}
                fontWeight={600}
                fill="var(--ds-text-subtle)"
              >
                {FAULT_TREE_CATEGORY_LABELS[node.nodeCategory]}
              </text>
              <text
                x={10}
                y={53}
                fontSize={10.5}
                fill="var(--ds-text)"
              >
                {truncateText(node.label, 30)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function FaultTreeEditor({
  nodes,
  capaId,
  minDepth = 2,
  saving = false,
  onSave,
}: FaultTreeEditorProps) {
  const [draftParentId, setDraftParentId] = useState<string>(nodes[nodes.length - 1]?.id ?? '');
  const [draftCategory, setDraftCategory] = useState<FaultTreeCategory>('DESIGN');
  const [draftLabel, setDraftLabel] = useState('');
  const [draftTaskKey, setDraftTaskKey] = useState('');
  const [draftActionable, setDraftActionable] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [viewMode, setViewMode] = useState<'graph-list' | 'list'>('graph-list');

  const analysis = useMemo(() => analyzeFaultTree(nodes), [nodes]);

  const orderedNodes = useMemo(() => {
    return [...nodes].sort((a, b) => (analysis.depths[a.id] ?? 0) - (analysis.depths[b.id] ?? 0));
  }, [analysis.depths, nodes]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftLabel.trim() || !onSave) return;
    const nextIndex = nodes.length + 1;
    const newNode: FaultTreeNode = {
      id: `ft-draft-${Date.now()}`,
      capaId,
      parentNodeId: draftParentId || undefined,
      nodeCode: `FT-${nextIndex}`,
      nodeCategory: draftCategory,
      label: draftLabel.trim(),
      isActionable: draftActionable,
      linkedTaskKey: draftTaskKey.trim() || undefined,
      createdAtUtc: new Date().toISOString(),
    };
    await onSave([...nodes, newNode]);
    setDraftLabel('');
    setDraftTaskKey('');
    setShowForm(false);
  };

  const handleDelete = async (id: string) => {
    if (!onSave) return;
    const nextNodes = nodes
      .filter((n) => n.id !== id)
      .map((n) => (n.parentNodeId === id ? { ...n, parentNodeId: undefined } : n));
    await onSave(nextNodes);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold text-[var(--ds-text)]">Fault-Tree DAG</span>
          <Lozenge appearance={analysis.maxDepth >= minDepth ? 'success' : 'moved'}>
            Depth {analysis.maxDepth} / min {minDepth}
          </Lozenge>
          <Lozenge appearance={analysis.hasSystemicNode ? 'success' : 'removed'}>
            {analysis.hasSystemicNode ? 'Systemic Verified' : 'No Systemic Node'}
          </Lozenge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {nodes.length > 0 && (
            <Button
              data-testid="btn-toggle-ft-view"
              size="compact"
              appearance="subtle"
              onClick={() => setViewMode((m) => (m === 'graph-list' ? 'list' : 'graph-list'))}
            >
              {viewMode === 'graph-list' ? 'List Only' : 'Graph + List'}
            </Button>
          )}
          {onSave && (
            <Button data-testid="btn-add-ft-node" size="compact" onClick={() => setShowForm((v) => !v)}>
              {showForm ? 'Cancel' : '+ Add Node'}
            </Button>
          )}
        </div>
      </div>

      {nodes.length > 0 && viewMode === 'graph-list' && (
        <FaultTreeDagDiagram nodes={orderedNodes} analysis={analysis} />
      )}

      {analysis.hasCycle && (
        <SectionMessage appearance="error" title="Cycle detected in Fault-Tree DAG">
          A node references one of its own descendants. Remove or reparent the cyclic link before running the gate.
        </SectionMessage>
      )}
      {analysis.orphanCodes.length > 0 && (
        <SectionMessage appearance="warning" title="Orphan node references detected">
          Nodes {analysis.orphanCodes.join(', ')} reference a missing parent node.
        </SectionMessage>
      )}
      {analysis.humanErrorCodes.length > 0 && !analysis.hasSystemicNode && (
        <SectionMessage appearance="error" title="Superficial human-error conclusion flagged">
          {analysis.humanErrorCodes.join(', ')} attributes failure to operator behavior without a deeper systemic cause (ISO 13485 §8.5.2c).
        </SectionMessage>
      )}

      {showForm && (
        <form
          onSubmit={handleAdd}
          className="rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-surface-sunken)] p-3 space-y-2.5"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="block text-[11px] font-semibold text-[var(--ds-text-subtle)]">
              Parent Node
              <select
                value={draftParentId}
                onChange={(e) => setDraftParentId(e.target.value)}
                className="mt-1 w-full rounded-[4px] border border-[var(--ds-border-bold)] bg-[var(--ds-surface)] px-2 py-1 text-[12px] text-[var(--ds-text)]"
              >
                <option value="">Root (Symptom)</option>
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.nodeCode}: {n.label.slice(0, 32)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[11px] font-semibold text-[var(--ds-text-subtle)]">
              Category
              <select
                data-testid="select-ft-category"
                value={draftCategory}
                onChange={(e) => setDraftCategory(e.target.value as FaultTreeCategory)}
                className="mt-1 w-full rounded-[4px] border border-[var(--ds-border-bold)] bg-[var(--ds-surface)] px-2 py-1 text-[12px] text-[var(--ds-text)]"
              >
                {(Object.keys(FAULT_TREE_CATEGORY_LABELS) as FaultTreeCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {FAULT_TREE_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[11px] font-semibold text-[var(--ds-text-subtle)]">
              Linked Jira Task (optional)
              <input
                type="text"
                value={draftTaskKey}
                onChange={(e) => setDraftTaskKey(e.target.value)}
                placeholder="e.g. MED-220"
                className="mt-1 w-full rounded-[4px] border border-[var(--ds-border-bold)] bg-[var(--ds-surface)] px-2 py-1 text-[12px] text-[var(--ds-text)]"
              />
            </label>
          </div>
          <label className="block text-[11px] font-semibold text-[var(--ds-text-subtle)]">
            Cause Description
            <input
              data-testid="input-ft-label"
              type="text"
              required
              value={draftLabel}
              onChange={(e) => setDraftLabel(e.target.value)}
              placeholder="Describe the concrete process, design, tooling, test, or SOP defect..."
              className="mt-1 w-full rounded-[4px] border border-[var(--ds-border-bold)] bg-[var(--ds-surface)] px-2 py-1 text-[12px] text-[var(--ds-text)]"
            />
          </label>
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--ds-text-subtle)]">
              <input
                type="checkbox"
                checked={draftActionable}
                onChange={(e) => setDraftActionable(e.target.checked)}
              />
              Actionable systemic cause
            </label>
            <Button data-testid="btn-save-ft-node" type="submit" appearance="primary" size="compact" disabled={saving || !draftLabel.trim()}>
              {saving ? 'Saving…' : 'Save Node'}
            </Button>
          </div>
        </form>
      )}

      <div className="space-y-1.5">
        {orderedNodes.length === 0 ? (
          <div className="rounded-[6px] border border-dashed border-[var(--ds-border-bold)] p-4 text-center text-[12px] text-[var(--ds-text-subtlest)]">
            No fault-tree nodes recorded yet. Add a root symptom and depth ≥ {minDepth} systemic causes.
          </div>
        ) : (
          orderedNodes.map((node) => {
            const depth = analysis.depths[node.id] ?? 0;
            const isHuman = analysis.humanErrorCodes.includes(node.nodeCode);
            const isSystemic = SYSTEMIC_CATEGORIES.has(node.nodeCategory);
            const isOrphan = analysis.orphanCodes.includes(node.nodeCode);

            return (
              <div
                key={node.id}
                style={{ marginLeft: `${Math.min(depth, 4) * 18}px` }}
                className={`flex items-start justify-between gap-2 rounded-[6px] border px-3 py-2 text-[12px] ${
                  isHuman
                    ? 'border-[var(--ds-background-danger-bold)]/70 bg-[var(--ds-background-danger)]'
                    : isOrphan
                      ? 'border-[var(--ds-background-warning-bold)]/70 bg-[var(--ds-background-warning)]'
                      : 'border-[var(--ds-border)] bg-[var(--ds-surface-sunken)]'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[11px] font-bold text-[var(--ds-text)]">
                      {depth > 0 ? '└ ' : ''}
                      {node.nodeCode}
                    </span>
                    <Lozenge appearance={isHuman ? 'removed' : isSystemic ? 'success' : 'default'}>
                      {FAULT_TREE_CATEGORY_LABELS[node.nodeCategory]}
                    </Lozenge>
                    <span className="text-[10px] text-[var(--ds-text-subtlest)] tabular-nums">d={depth}</span>
                    {node.linkedTaskKey && (
                      <Lozenge appearance="inprogress">{node.linkedTaskKey}</Lozenge>
                    )}
                    {isHuman && <Lozenge appearance="removed" isBold>Human-Error Flag</Lozenge>}
                    {isOrphan && <Lozenge appearance="moved">Orphan</Lozenge>}
                  </div>
                  <p className="m-0 text-[12px] leading-4 text-[var(--ds-text)]">{node.label}</p>
                </div>
                {onSave && (
                  <Button
                    size="compact"
                    appearance="subtle"
                    aria-label={`Remove ${node.nodeCode}`}
                    disabled={saving}
                    onClick={() => void handleDelete(node.id)}
                  >
                    Remove
                  </Button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
