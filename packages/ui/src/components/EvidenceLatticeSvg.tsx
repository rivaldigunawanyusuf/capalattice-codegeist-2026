import React, { useMemo, useState } from 'react';
import type { EvidenceLatticeNode, EvidenceLatticeResponse } from '../types/contracts';
import { Lozenge } from './AdsPrimitives';

export interface EvidenceLatticeSvgProps {
  lattice: EvidenceLatticeResponse;
}

interface PositionedNode extends EvidenceLatticeNode {
  x: number;
  y: number;
  w: number;
  h: number;
  stroke: string;
  fill: string;
  accent: string;
  typeLabel: string;
}

function nodePalette(node: EvidenceLatticeNode): {
  stroke: string;
  fill: string;
  accent: string;
  typeLabel: string;
} {
  if (node.status === 'DRIFT_DETECTED') {
    return {
      stroke: 'var(--ds-background-warning-bold)',
      fill: 'var(--ds-background-warning)',
      accent: 'var(--ds-text-warning)',
      typeLabel: node.type === 'CONFLUENCE_SOP' ? 'CONFLUENCE SOP' : node.type,
    };
  }
  if (node.status === 'BLOCKED') {
    return {
      stroke: 'var(--ds-background-danger-bold)',
      fill: 'var(--ds-background-danger)',
      accent: 'var(--ds-text-danger)',
      typeLabel: node.type === 'CAPA' ? 'CAPA · BLOCKED' : node.type === 'FAULT_TREE' ? 'FAULT-TREE' : node.type,
    };
  }
  if (node.type === 'JSM_COMPLAINT') {
    return {
      stroke: 'var(--ds-link)',
      fill: 'var(--ds-surface-raised)',
      accent: 'var(--ds-link)',
      typeLabel: 'JSM COMPLAINT',
    };
  }
  if (node.type === 'AI_PROVENANCE' || node.type === 'JIRA_FIX') {
    return {
      stroke: 'var(--ds-background-discovery-bold)',
      fill: 'var(--ds-background-discovery)',
      accent: 'var(--ds-text-discovery)',
      typeLabel: node.type === 'AI_PROVENANCE' ? 'AI PROVENANCE' : 'JIRA FIX + MCP',
    };
  }
  if (node.type === 'CONFLUENCE_SOP') {
    return {
      stroke: 'var(--ds-background-success-bold)',
      fill: 'var(--ds-background-success)',
      accent: 'var(--ds-text-success)',
      typeLabel: 'CONFLUENCE SOP',
    };
  }
  return {
    stroke: 'var(--ds-border-bold)',
    fill: 'var(--ds-surface-raised)',
    accent: 'var(--ds-text-subtle)',
    typeLabel: node.type,
  };
}

export function EvidenceLatticeSvg({ lattice }: EvidenceLatticeSvgProps) {
  const [selectedId, setSelectedId] = useState<string>(lattice.nodes[2]?.id ?? lattice.nodes[0]?.id ?? '');

  const positioned = useMemo<PositionedNode[]>(() => {
    const intakes = lattice.nodes.filter((n) => n.type === 'JSM_COMPLAINT');
    const center = lattice.nodes.filter((n) => n.type === 'CAPA');
    const evidence = lattice.nodes.filter(
      (n) => n.type !== 'JSM_COMPLAINT' && n.type !== 'CAPA'
    );

    const placeColumn = (items: EvidenceLatticeNode[], x: number, w: number, h: number) => {
      const gap = 22;
      const totalH = items.length * h + Math.max(0, items.length - 1) * gap;
      const startY = Math.max(24, (320 - totalH) / 2);
      return items.map((item, idx) => ({
        ...item,
        x,
        y: startY + idx * (h + gap),
        w,
        h,
        ...nodePalette(item),
      }));
    };

    return [
      ...placeColumn(intakes, 24, 156, 68),
      ...placeColumn(center, 250, 174, 88),
      ...placeColumn(evidence, 496, 184, 68),
    ];
  }, [lattice.nodes]);

  const byId = useMemo(() => new Map(positioned.map((n) => [n.id, n])), [positioned]);
  const selected = byId.get(selectedId) ?? positioned[0];

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-surface-sunken)] p-2">
        <svg
          viewBox="0 0 704 320"
          className="h-auto w-full min-w-[580px]"
          role="img"
          aria-label={`Evidence Lattice graph for ${lattice.capa.capaKey}`}
        >
          <defs>
            <marker id="edge-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 8 5 L 0 9 z" fill="var(--ds-border-bold)" />
            </marker>
            <marker id="edge-arrow-alert" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 8 5 L 0 9 z" fill="var(--ds-background-danger-bold)" />
            </marker>
          </defs>

          {lattice.edges.map((edge, idx) => {
            const src = byId.get(edge.source);
            const tgt = byId.get(edge.target);
            if (!src || !tgt) return null;
            const x1 = src.x + src.w;
            const y1 = src.y + src.h / 2;
            const x2 = tgt.x;
            const y2 = tgt.y + tgt.h / 2;
            const mx = (x1 + x2) / 2;
            const isDrift = tgt.status === 'DRIFT_DETECTED' || src.status === 'DRIFT_DETECTED';
            const strokeColor = isDrift
              ? 'var(--ds-background-warning-bold)'
              : edge.alert
                ? 'var(--ds-background-danger-bold)'
                : 'var(--ds-link)';

            return (
              <g key={`${edge.source}-${edge.target}-${idx}`}>
                <path
                  d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={edge.alert || isDrift ? 2.25 : 1.75}
                  strokeDasharray={isDrift ? '6,4' : undefined}
                  markerEnd={edge.alert ? 'url(#edge-arrow-alert)' : 'url(#edge-arrow)'}
                  className={isDrift ? 'animate-drift-pulse' : undefined}
                />
              </g>
            );
          })}

          {positioned.map((node) => {
            const isSelected = selected?.id === node.id;
            const isDrift = node.status === 'DRIFT_DETECTED';
            return (
              <g
                key={node.id}
                role="button"
                tabIndex={0}
                aria-label={`${node.typeLabel} ${node.key}: ${node.label}`}
                aria-pressed={isSelected}
                onClick={() => setSelectedId(node.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedId(node.id);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                {isDrift && (
                  <rect
                    x={node.x - 4}
                    y={node.y - 4}
                    width={node.w + 8}
                    height={node.h + 8}
                    rx={10}
                    fill="none"
                    stroke="var(--ds-background-warning-bold)"
                    strokeWidth="2"
                    className="animate-drift-pulse"
                  />
                )}
                <rect
                  x={node.x}
                  y={node.y}
                  width={node.w}
                  height={node.h}
                  rx={7}
                  fill={node.fill}
                  stroke={isSelected ? 'var(--ds-link)' : node.stroke}
                  strokeWidth={isSelected ? 2.5 : 1.5}
                />
                <text
                  x={node.x + 12}
                  y={node.y + 19}
                  fill={node.accent}
                  fontSize="9.5"
                  fontWeight="700"
                  letterSpacing="0.04em"
                >
                  {node.typeLabel}
                </text>
                <text
                  x={node.x + 12}
                  y={node.y + 38}
                  fill="var(--ds-text)"
                  fontSize="13"
                  fontWeight="700"
                >
                  {node.key}
                </text>
                <text
                  x={node.x + 12}
                  y={node.y + 54}
                  fill="var(--ds-text-subtle)"
                  fontSize="10.5"
                >
                  {node.label.length > 26 ? `${node.label.slice(0, 25)}…` : node.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ds-text-subtlest)]">
        <div className="flex flex-wrap items-center gap-3">
          <span>● <strong className="text-[var(--ds-link)]">Blue:</strong> Complaint Intake</span>
          <span>● <strong className="text-[var(--ds-text-danger)]">Red:</strong> Hard Gate Block</span>
          <span>● <strong className="text-[var(--ds-text-warning)]">Amber:</strong> SOP Drift Pulse</span>
          <span>● <strong className="text-[var(--ds-text-discovery)]">Purple:</strong> Jira Fix / AI Provenance</span>
        </div>
        <Lozenge appearance={lattice.discoveryMode === 'teamwork-graph' ? 'inprogress' : 'default'}>
          {lattice.discoveryMode}
        </Lozenge>
      </div>

      {selected && (
        <div className="rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-surface-raised)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[13px] font-bold text-[var(--ds-text)]">{selected.key}</span>
              <Lozenge
                appearance={
                  selected.status === 'DRIFT_DETECTED'
                    ? 'moved'
                    : selected.status === 'BLOCKED'
                      ? 'removed'
                      : selected.status === 'SYNCED' || selected.status === 'PASSED'
                        ? 'success'
                        : 'inprogress'
                }
              >
                {selected.status.replace(/_/g, ' ')}
              </Lozenge>
            </div>
            <span className="text-[11px] uppercase tracking-wider text-[var(--ds-text-subtlest)]">
              {selected.typeLabel}
            </span>
          </div>
          <p className="mt-1 mb-0 text-[12px] text-[var(--ds-text-subtle)]">{selected.label}</p>
        </div>
      )}
    </div>
  );
}
