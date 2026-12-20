import { asUser } from '@forge/api';
import type { DiscoveryMode, EvidenceLatticeResponse } from '@capalattice/domain-rules';
import type { CapaRepository } from '../db/repositories';

export type TeamworkGraphQueryFn = (
  query: string,
  variables?: Record<string, unknown>,
) => Promise<unknown>;

export interface TeamworkGraphProbeResult {
  connected: boolean;
  echo?: string;
  error?: string;
}

export interface BuildEvidenceLatticeOptions {
  queryKey?: string;
  queryParams?: Record<string, unknown>;
  queryFn?: TeamworkGraphQueryFn;
}

interface CustomQueryEdgeNode {
  id?: string;
  type?: string;
  key?: string;
  title?: string;
  name?: string;
  status?: string;
  relation?: string;
}

const ECHO_QUERY = 'query { echo(myString: "Hello CapaLattice") }';

const CUSTOM_QUERY_DOCUMENT = `query CapaEvidenceLattice($queryKey: String!, $queryParams: JSON) {
  customQuery(queryKey: $queryKey, queryParams: $queryParams, first: 25) {
    edges {
      node {
        id
        type
        key
        title
        name
        status
        relation
      }
    }
  }
}`;

async function defaultTeamworkGraphQuery(
  query: string,
  variables?: Record<string, unknown>,
): Promise<unknown> {
  const response = await asUser().requestTeamworkGraph(query, variables);
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(
      `Teamwork Graph request failed (HTTP ${response.status})${body ? `: ${body.slice(0, 200)}` : ''}`,
    );
  }
  return response.json();
}

export async function probeTeamworkGraphConnectivity(
  queryFn: TeamworkGraphQueryFn = defaultTeamworkGraphQuery,
): Promise<TeamworkGraphProbeResult> {
  try {
    const payload = (await queryFn(ECHO_QUERY)) as {
      data?: { echo?: string };
      errors?: Array<{ message?: string }>;
    };
    if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
      return {
        connected: false,
        error: payload.errors[0]?.message ?? 'Teamwork Graph returned GraphQL errors.',
      };
    }
    const echo = payload?.data?.echo;
    return {
      connected: typeof echo === 'string' && echo.length > 0,
      echo,
    };
  } catch (err) {
    return {
      connected: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function extractCustomQueryNodes(payload: unknown): CustomQueryEdgeNode[] {
  if (!payload || typeof payload !== 'object') {
    return [];
  }
  const data = (payload as { data?: Record<string, unknown> }).data;
  const customQuery = data?.customQuery as Record<string, unknown> | undefined;
  const edges = customQuery?.edges;
  if (!Array.isArray(edges)) {
    return [];
  }
  const nodes: CustomQueryEdgeNode[] = [];
  for (const edge of edges) {
    if (edge && typeof edge === 'object' && 'node' in edge) {
      const node = (edge as { node?: unknown }).node;
      if (node && typeof node === 'object') {
        nodes.push(node as CustomQueryEdgeNode);
      }
    }
  }
  return nodes;
}

export async function buildEvidenceLattice(
  repo: CapaRepository,
  capaKey: string,
  options: BuildEvidenceLatticeOptions = {},
): Promise<EvidenceLatticeResponse> {
  const capa = await repo.getCapaByKey(capaKey);
  if (!capa) {
    throw new Error(`CAPA record not found for key: ${capaKey}`);
  }

  const [evidenceLinks, faultTreeNodes, sopSnapshots, aiProvenance] = await Promise.all([
    repo.listEvidenceLinks(capa.id),
    repo.listFaultTreeNodes(capa.id),
    repo.listSopSnapshots(capa.id),
    repo.listAiProvenance(capa.id),
  ]);

  const nodes: EvidenceLatticeResponse['nodes'] = [];
  const edges: EvidenceLatticeResponse['edges'] = [];
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();

  const addNode = (node: { id: string; type: string; key: string; label: string; status: string }) => {
    if (nodeIds.has(node.id)) {
      return;
    }
    nodeIds.add(node.id);
    nodes.push(node);
  };

  const addEdge = (edge: { source: string; target: string; label: string; alert?: boolean }) => {
    const signature = `${edge.source}|${edge.target}|${edge.label}`;
    if (edgeIds.has(signature)) {
      return;
    }
    edgeIds.add(signature);
    edges.push(edge);
  };

  const rootNodeId = `CAPA:${capa.capaKey}`;
  addNode({
    id: rootNodeId,
    type: 'CAPA',
    key: capa.capaKey,
    label: capa.title,
    status: capa.fsmState,
  });

  let discoveryMode: DiscoveryMode = capa.isSandboxSeed ? 'sandbox-seed' : 'rest-sql-fallback';
  const configuredQueryKey = options.queryKey?.trim() ?? '';

  if (configuredQueryKey.length > 0) {
    const queryFn = options.queryFn ?? defaultTeamworkGraphQuery;
    try {
      const twgPayload = await queryFn(CUSTOM_QUERY_DOCUMENT, {
        queryKey: configuredQueryKey,
        queryParams: {
          capaKey: capa.capaKey,
          jiraIssueKey: capa.jiraIssueKey ?? capa.capaKey,
          componentKey: capa.componentKey,
          ...(options.queryParams ?? {}),
        },
      });
      const twgNodes = extractCustomQueryNodes(twgPayload);
      if (twgNodes.length > 0) {
        discoveryMode = 'teamwork-graph';
        for (const remote of twgNodes) {
          const remoteType = typeof remote.type === 'string' && remote.type ? remote.type : 'GRAPH_ENTITY';
          const remoteKey =
            typeof remote.key === 'string' && remote.key
              ? remote.key
              : typeof remote.id === 'string' && remote.id
                ? remote.id
                : 'UNKNOWN';
          const remoteId = `${remoteType}:${remoteKey}`;
          addNode({
            id: remoteId,
            type: remoteType,
            key: remoteKey,
            label: remote.title ?? remote.name ?? remoteKey,
            status: remote.status ?? 'LINKED',
          });
          addEdge({
            source: rootNodeId,
            target: remoteId,
            label: remote.relation ?? 'RELATED_TO',
          });
        }
      }
    } catch {
      discoveryMode = capa.isSandboxSeed ? 'sandbox-seed' : 'rest-sql-fallback';
    }
  }

  for (const link of evidenceLinks) {
    const sourceId = `${link.sourceType}:${link.sourceKey}`;
    const targetId = `${link.targetType}:${link.targetKey}`;
    addNode({
      id: sourceId,
      type: link.sourceType,
      key: link.sourceKey,
      label: link.sourceKey,
      status: link.discoveryMode,
    });
    addNode({
      id: targetId,
      type: link.targetType,
      key: link.targetKey,
      label: link.targetKey,
      status: link.discoveryMode,
    });
    addEdge({
      source: sourceId,
      target: targetId,
      label: link.relationLabel,
    });
    if (link.discoveryMode === 'teamwork-graph' && discoveryMode !== 'sandbox-seed') {
      discoveryMode = 'teamwork-graph';
    }
  }

  const faultTreeNodeById = new Map(faultTreeNodes.map((ft) => [ft.id, ft]));
  for (const ft of faultTreeNodes) {
    const ftNodeId = `FAULT_NODE:${ft.nodeCode}`;
    addNode({
      id: ftNodeId,
      type: 'FAULT_NODE',
      key: ft.nodeCode,
      label: ft.label,
      status: ft.nodeCategory,
    });
    if (ft.parentNodeId && faultTreeNodeById.has(ft.parentNodeId)) {
      const parent = faultTreeNodeById.get(ft.parentNodeId)!;
      addEdge({
        source: `FAULT_NODE:${parent.nodeCode}`,
        target: ftNodeId,
        label: 'CAUSED_BY',
      });
    } else {
      addEdge({
        source: rootNodeId,
        target: ftNodeId,
        label: 'ANALYZES',
      });
    }
  }

  for (const sop of sopSnapshots) {
    const sopId = `SOP:${sop.sopCode}`;
    const isDrifted = sop.driftStatus === 'DRIFT_DETECTED';
    addNode({
      id: sopId,
      type: 'SOP',
      key: sop.sopCode,
      label: sop.sopTitle,
      status: sop.driftStatus,
    });
    addEdge({
      source: rootNodeId,
      target: sopId,
      label: isDrifted ? 'SOP_DRIFT_DETECTED' : 'GOVERNED_BY',
      alert: isDrifted,
    });
  }

  for (const att of aiProvenance) {
    const aiKey = att.jiraIssueKey ? `${att.agentName}-${att.jiraIssueKey}` : att.id.slice(0, 8);
    const aiId = `AI_PROVENANCE:${aiKey}`;
    addNode({
      id: aiId,
      type: 'AI_PROVENANCE',
      key: aiKey,
      label: `${att.agentName} (${att.modelId})`,
      status: att.testsPassed ? 'TESTS_PASSED' : 'TESTS_PENDING',
    });
    addEdge({
      source: rootNodeId,
      target: aiId,
      label: 'ATTESTED_BY',
      alert: !att.testsPassed,
    });
  }

  return {
    capa,
    discoveryMode,
    nodes,
    edges,
  };
}
