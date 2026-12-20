/**
 * Default Forge-bound exports for all 8 canonical Rovo / Skill / MCP actions.
 * Keys map 1:1 with manifest.yml modules.action, rovo:mcp.tools, and SKILL.md allowed-tools.
 */

import { CapaRepository } from '../db/repositories';
import { createForgeSqlExecutor } from '../db/sqlClient';
import { createActionHandlers, type ActionDeps } from './capaActions';

export { createActionHandlers, type ActionDeps };
export type {
  ActiveCapaContextResponse,
  CapaActionHandlers,
  CapaKeyPayload,
  CheckRecurrenceClustersPayload,
  CheckRecurrenceClustersResponse,
  DraftAuditPacketResponse,
  EvaluateCapaGatePayload,
  ForgeActionContext,
  RecordAiProvenancePayload,
  RecordAiProvenanceResponse,
  ValidateFaultTreeRcaResponse,
  VerifySopDriftResponse,
} from './capaActions';

let cachedHandlers: ReturnType<typeof createActionHandlers> | null = null;

function getHandlers(): ReturnType<typeof createActionHandlers> {
  if (!cachedHandlers) {
    cachedHandlers = createActionHandlers({
      repo: new CapaRepository(createForgeSqlExecutor()),
    });
  }
  return cachedHandlers;
}

export const fnGetActiveCapaContext = (
  ...args: Parameters<ReturnType<typeof createActionHandlers>['getActiveCapaContext']>
) => getHandlers().getActiveCapaContext(...args);

export const fnEvaluateCapaGate = (
  ...args: Parameters<ReturnType<typeof createActionHandlers>['evaluateCapaGate']>
) => getHandlers().evaluateCapaGate(...args);

export const fnValidateFaultTreeRca = (
  ...args: Parameters<ReturnType<typeof createActionHandlers>['validateFaultTreeRca']>
) => getHandlers().validateFaultTreeRca(...args);

export const fnCheckRecurrenceClusters = (
  ...args: Parameters<ReturnType<typeof createActionHandlers>['checkRecurrenceClusters']>
) => getHandlers().checkRecurrenceClusters(...args);

export const fnVerifySopDrift = (
  ...args: Parameters<ReturnType<typeof createActionHandlers>['verifySopDrift']>
) => getHandlers().verifySopDrift(...args);

export const fnVerifyAuditLedgerChain = (
  ...args: Parameters<ReturnType<typeof createActionHandlers>['verifyAuditLedgerChain']>
) => getHandlers().verifyAuditLedgerChain(...args);

export const fnRecordAiProvenance = (
  ...args: Parameters<ReturnType<typeof createActionHandlers>['recordAiProvenance']>
) => getHandlers().recordAiProvenance(...args);

export const fnDraftAuditPacket = (
  ...args: Parameters<ReturnType<typeof createActionHandlers>['draftAuditPacket']>
) => getHandlers().draftAuditPacket(...args);
