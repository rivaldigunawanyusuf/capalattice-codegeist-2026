/**
 * CapaLattice Forge Function Entrypoint.
 * Exports every handler referenced in apps/forge-app/manifest.yml.
 */

export { resolverHandler } from './resolvers/uiResolver';
export { workflowValidatorHandler } from './validators/capaWorkflowValidator';
export { jiraIssueTriggerHandler } from './triggers/jiraIssueTrigger';
export { confluenceSopTriggerHandler } from './triggers/confluenceSopTrigger';
export { migrationTriggerHandler } from './triggers/migrationTrigger';

export {
  fnGetActiveCapaContext,
  fnEvaluateCapaGate,
  fnValidateFaultTreeRca,
  fnCheckRecurrenceClusters,
  fnVerifySopDrift,
  fnVerifyAuditLedgerChain,
  fnRecordAiProvenance,
  fnDraftAuditPacket,
} from './actions/index';
