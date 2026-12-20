/**
 * Deterministic Fault-Tree DAG validator:
 * - Causal depth (maximum edge distance from any root node)
 * - 3-color DFS cycle detection
 * - Orphan parent reference detection
 * - Systemic root-cause category verification
 * - Anti-superficial RCA phrase detection
 */

import type { FaultTreeNode } from './contracts.js';
import type { PolicyPack } from './rulesets.js';

export interface FaultTreeValidationResult {
  nodeCount: number;
  rootNodeIds: string[];
  causalDepth: number;
  hasCycle: boolean;
  cycleNodeIds: string[];
  orphanNodeIds: string[];
  hasSystemicNode: boolean;
  systemicNodeIds: string[];
  superficialPhraseMatched?: string;
  isSuperficialRca: boolean;
}

const COLOR_WHITE = 0;
const COLOR_GRAY = 1;
const COLOR_BLACK = 2;

function hasParentReference(node: FaultTreeNode): node is FaultTreeNode & { parentNodeId: string } {
  // Seed JSON and external payloads may emit null even when typed optional.
  return typeof node.parentNodeId === 'string' && node.parentNodeId.length > 0;
}

export function validateFaultTree(
  nodes: FaultTreeNode[],
  pack: PolicyPack,
  rootCauseSummary?: string,
): FaultTreeValidationResult {
  const nodeById = new Map<string, FaultTreeNode>();
  for (const node of nodes) {
    nodeById.set(node.id, node);
  }

  const rootNodeIds: string[] = [];
  const orphanNodeIds: string[] = [];
  const childrenByParent = new Map<string, string[]>();

  for (const node of nodes) {
    if (!hasParentReference(node)) {
      rootNodeIds.push(node.id);
      continue;
    }

    if (!nodeById.has(node.parentNodeId)) {
      orphanNodeIds.push(node.id);
      continue;
    }

    const children = childrenByParent.get(node.parentNodeId);
    if (children) {
      children.push(node.id);
    } else {
      childrenByParent.set(node.parentNodeId, [node.id]);
    }
  }

  // 3-color DFS across every node catches disconnected cycles and self-loops.
  const color = new Map<string, number>();
  const cycleNodeIdSet = new Set<string>();
  let hasCycle = false;

  const detectCycleDfs = (nodeId: string): void => {
    color.set(nodeId, COLOR_GRAY);
    const children = childrenByParent.get(nodeId) ?? [];
    for (const childId of children) {
      const childColor = color.get(childId) ?? COLOR_WHITE;
      if (childColor === COLOR_GRAY) {
        hasCycle = true;
        cycleNodeIdSet.add(nodeId);
        cycleNodeIdSet.add(childId);
      } else if (childColor === COLOR_WHITE) {
        detectCycleDfs(childId);
      }
    }
    color.set(nodeId, COLOR_BLACK);
  };

  for (const node of nodes) {
    if ((color.get(node.id) ?? COLOR_WHITE) === COLOR_WHITE) {
      detectCycleDfs(node.id);
    }
  }

  // Compute maxEdgesFromRoot starting from root nodes; guard active stack for cycles.
  const depthMemo = new Map<string, number>();
  const activeStack = new Set<string>();

  const computeDepth = (nodeId: string): number => {
    const cached = depthMemo.get(nodeId);
    if (cached !== undefined) {
      return cached;
    }
    if (activeStack.has(nodeId)) {
      return 0;
    }

    activeStack.add(nodeId);
    let maxChildEdgeDepth = 0;
    const children = childrenByParent.get(nodeId) ?? [];
    for (const childId of children) {
      if (activeStack.has(childId)) {
        continue;
      }
      const candidate = 1 + computeDepth(childId);
      if (candidate > maxChildEdgeDepth) {
        maxChildEdgeDepth = candidate;
      }
    }
    activeStack.delete(nodeId);

    // Only memoize paths untouched by an active cycle frame.
    if (!hasCycle) {
      depthMemo.set(nodeId, maxChildEdgeDepth);
    }
    return maxChildEdgeDepth;
  };

  let causalDepth = 0;
  for (const rootId of rootNodeIds) {
    const depth = computeDepth(rootId);
    if (depth > causalDepth) {
      causalDepth = depth;
    }
  }

  const systemicCategories = new Set(pack.rules.requireSystemicNodeCategories);
  const systemicNodeIds = nodes
    .filter((node) => systemicCategories.has(node.nodeCategory))
    .map((node) => node.id);
  const hasSystemicNode = systemicNodeIds.length > 0;

  const normalizedSummary = (rootCauseSummary ?? '').toLowerCase();
  const superficialPhraseMatched = pack.rules.bannedSuperficialRcaPhrases.find((phrase) =>
    normalizedSummary.includes(phrase.toLowerCase()),
  );
  const isSuperficialRca =
    superficialPhraseMatched !== undefined &&
    (causalDepth < pack.rules.minFaultTreeDepth || !hasSystemicNode);

  return {
    nodeCount: nodes.length,
    rootNodeIds,
    causalDepth,
    hasCycle,
    cycleNodeIds: Array.from(cycleNodeIdSet),
    orphanNodeIds,
    hasSystemicNode,
    systemicNodeIds,
    superficialPhraseMatched,
    isSuperficialRca,
  };
}
