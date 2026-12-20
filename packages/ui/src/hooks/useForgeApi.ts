import { useCallback, useMemo } from 'react';
import { invoke } from '@forge/bridge';
import type {
  CapaDetail,
  CapaFsmState,
  ChainVerificationReport,
  ConfluenceSopStatus,
  DashboardSummary,
  EvidencePacket,
  FaultTreeCategory,
  GateEvaluationResult,
  SeedSandboxResult,
  ValidatorConfig,
} from '../types/contracts';
import {
  buildGateEvaluation,
  getPreviewCapaDetail,
  getPreviewConfluenceSopStatus,
  getPreviewDashboardSummary,
  getPreviewEvidencePacket,
  getPreviewValidatorDefaults,
} from '../lib/previewData';
import { verifyAuditChainLocally } from '../lib/hashChain';

export interface SaveFaultTreeInput {
  capaKey: string;
  nodes: Array<{
    id?: string;
    parentNodeId?: string;
    nodeCode: string;
    nodeCategory: FaultTreeCategory;
    label: string;
    isActionable: boolean;
    linkedTaskKey?: string;
  }>;
}

export interface SaveFmeaInput {
  capaKey: string;
  phase: 'INITIAL' | 'RESIDUAL';
  failureModeCode: string;
  severity: number;
  occurrence: number;
  detectability: number;
  rationale?: string;
}

export interface TransitionCapaInput {
  capaKey: string;
  toState: CapaFsmState;
  rationale?: string;
}

export interface SeedSandboxInput {
  createLiveArtifacts?: boolean;
}

export type ForgeRpcName =
  | 'getDashboardSummary'
  | 'getCapaDetail'
  | 'evaluateCapaGate'
  | 'saveFaultTreeNodes'
  | 'saveFmeaAssessment'
  | 'transitionCapaState'
  | 'promoteClusterToCapa'
  | 'verifySopDrift'
  | 'rebaselineSop'
  | 'verifyAuditChain'
  | 'exportAuditPacket'
  | 'seedSandbox'
  | 'resetSandbox'
  | 'getConfluenceSopStatus'
  | 'getValidatorConfigDefaults';

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string') return err;
  return 'Unexpected resolver error. Please try again.';
}

export function useForgeApi(isForge: boolean) {
  const callResolver = useCallback(
    async <T>(name: ForgeRpcName, payload?: Record<string, unknown>): Promise<T> => {
      try {
        return (await invoke<T>(name, payload)) as T;
      } catch (err) {
        throw new Error(`[${name}] ${extractErrorMessage(err)}`);
      }
    },
    []
  );

  return useMemo(
    () => ({
      isPreviewMode: !isForge,

      getDashboardSummary: async (projectKey?: string): Promise<DashboardSummary> => {
        if (isForge) return callResolver<DashboardSummary>('getDashboardSummary', projectKey ? { projectKey } : undefined);
        return getPreviewDashboardSummary();
      },

      getCapaDetail: async (capaKey?: string): Promise<CapaDetail> => {
        if (isForge) return callResolver<CapaDetail>('getCapaDetail', capaKey ? { capaKey } : undefined);
        return getPreviewCapaDetail(capaKey);
      },

      evaluateCapaGate: async (capaKey: string, toState?: CapaFsmState): Promise<GateEvaluationResult> => {
        if (isForge) return callResolver<GateEvaluationResult>('evaluateCapaGate', { capaKey, toState });
        return buildGateEvaluation(capaKey);
      },

      saveFaultTreeNodes: async (input: SaveFaultTreeInput): Promise<CapaDetail> => {
        if (isForge) return callResolver<CapaDetail>('saveFaultTreeNodes', input as unknown as Record<string, unknown>);
        const detail = await getPreviewCapaDetail(input.capaKey);
        return {
          ...detail,
          faultTree: input.nodes.map((node, idx) => ({
            id: node.id ?? `local-${idx + 1}`,
            capaId: detail.capa.id,
            parentNodeId: node.parentNodeId,
            nodeCode: node.nodeCode,
            nodeCategory: node.nodeCategory,
            label: node.label,
            isActionable: node.isActionable,
            linkedTaskKey: node.linkedTaskKey,
            createdAtUtc: new Date().toISOString(),
          })),
        };
      },

      saveFmeaAssessment: async (input: SaveFmeaInput): Promise<CapaDetail> => {
        if (isForge) return callResolver<CapaDetail>('saveFmeaAssessment', input as unknown as Record<string, unknown>);
        const detail = await getPreviewCapaDetail(input.capaKey);
        const rpn = input.severity * input.occurrence * input.detectability;
        const riskBand = rpn >= 250 ? 'CRITICAL' : rpn >= 150 ? 'HIGH' : rpn >= 75 ? 'MEDIUM' : 'LOW';
        const updated = [
          ...detail.fmeaAssessments.filter((f) => f.phase !== input.phase),
          {
            id: `local-fmea-${input.phase}`,
            capaId: detail.capa.id,
            phase: input.phase,
            failureModeCode: input.failureModeCode,
            severity: input.severity,
            occurrence: input.occurrence,
            detectability: input.detectability,
            rpn,
            riskBand,
            rationale: input.rationale,
            assessedBy: 'local-preview-user',
            assessedAtUtc: new Date().toISOString(),
          } as const,
        ];
        return { ...detail, fmeaAssessments: updated };
      },

      transitionCapaState: async (input: TransitionCapaInput): Promise<GateEvaluationResult> => {
        if (isForge) return callResolver<GateEvaluationResult>('transitionCapaState', input as unknown as Record<string, unknown>);
        return buildGateEvaluation(input.capaKey);
      },

      promoteClusterToCapa: async (clusterKey: string): Promise<{ capaKey: string; message: string }> => {
        if (isForge) return callResolver<{ capaKey: string; message: string }>('promoteClusterToCapa', { clusterKey });
        return { capaKey: 'CAPA-205', message: `Preview: escalated ${clusterKey} to draft CAPA-205.` };
      },

      verifySopDrift: async (capaKey?: string, confluencePageId?: string): Promise<ConfluenceSopStatus | CapaDetail> => {
        if (isForge) return callResolver<ConfluenceSopStatus | CapaDetail>('verifySopDrift', { capaKey, confluencePageId });
        if (capaKey) return getPreviewCapaDetail(capaKey);
        return getPreviewConfluenceSopStatus();
      },

      rebaselineSop: async (confluencePageId: string, capaKey?: string): Promise<ConfluenceSopStatus | CapaDetail> => {
        if (isForge) return callResolver<ConfluenceSopStatus | CapaDetail>('rebaselineSop', { confluencePageId, capaKey });
        if (capaKey) {
          const detail = await getPreviewCapaDetail(capaKey);
          return {
            ...detail,
            sopSnapshots: detail.sopSnapshots.map((s) =>
              s.confluencePageId === confluencePageId
                ? {
                    ...s,
                    baselineVersion: s.latestVersion,
                    baselineSha256: s.latestSha256,
                    driftStatus: 'SYNCED',
                    lastCheckedAtUtc: new Date().toISOString(),
                  }
                : s
            ),
          };
        }
        const status = getPreviewConfluenceSopStatus();
        return {
          ...status,
          baselineVersion: status.latestVersion,
          baselineSha256: status.latestSha256,
          driftStatus: 'SYNCED',
          lastCheckedAtUtc: new Date().toISOString(),
          linkedCapas: status.linkedCapas.map((c) => ({ ...c, blockedByDrift: false })),
        };
      },

      verifyAuditChain: async (capaKey?: string): Promise<ChainVerificationReport> => {
        if (isForge) return callResolver<ChainVerificationReport>('verifyAuditChain', capaKey ? { capaKey } : undefined);
        const detail = await getPreviewCapaDetail(capaKey);
        const report = await verifyAuditChainLocally(detail.auditLedger, detail.capa.capaKey);
        return {
          capaKey: report.capaKey,
          entryCount: report.entryCount,
          chainValid: report.chainValid,
          genesisHash: report.genesisHash,
          headHash: report.headHash,
          brokenAtSeq: report.brokenAtSeq,
          verifiedAtUtc: report.verifiedAtUtc,
        };
      },

      exportAuditPacket: async (capaKey?: string): Promise<EvidencePacket> => {
        if (isForge) return callResolver<EvidencePacket>('exportAuditPacket', capaKey ? { capaKey } : undefined);
        return getPreviewEvidencePacket(capaKey);
      },

      seedSandbox: async (input: SeedSandboxInput = {}): Promise<SeedSandboxResult> => {
        if (isForge) return callResolver<SeedSandboxResult>('seedSandbox', input as Record<string, unknown>);
        return {
          seeded: true,
          capasCreated: 3,
          eventsCreated: 6,
          ledgerEntriesCreated: 10,
          liveArtifactsCreated: input.createLiveArtifacts ? 3 : 0,
          message: 'Local Preview Mode: simulated seeding 4 compliance scenarios.',
        };
      },

      resetSandbox: async (): Promise<{ reset: boolean; message: string }> => {
        if (isForge) return callResolver<{ reset: boolean; message: string }>('resetSandbox');
        return { reset: true, message: 'Local Preview Mode: sandbox reset simulated.' };
      },

      getConfluenceSopStatus: async (confluencePageId?: string): Promise<ConfluenceSopStatus> => {
        if (isForge) return callResolver<ConfluenceSopStatus>('getConfluenceSopStatus', confluencePageId ? { confluencePageId } : undefined);
        return getPreviewConfluenceSopStatus();
      },

      getValidatorConfigDefaults: async (): Promise<ValidatorConfig> => {
        if (isForge) return callResolver<ValidatorConfig>('getValidatorConfigDefaults');
        return getPreviewValidatorDefaults();
      },
    }),
    [callResolver, isForge]
  );
}
