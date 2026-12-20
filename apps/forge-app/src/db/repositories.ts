import {
  GENESIS_PREV_HASH,
  createLedgerEntry,
  detectRecurrenceClusters,
  type AiProvenanceAttestation,
  type AuditLedgerEntry,
  type CapaFsmState,
  type CapaRecord,
  type DiscoveryMode,
  type FaultTreeCategory,
  type FaultTreeNode,
  type FmeaAssessment,
  type LedgerEventType,
  type NonconformanceEvent,
  type PolicyPackId,
  type PolicyViolation,
  type RecurrenceCluster,
  type RiskBand,
  type SafetyClass,
  type SopDriftStatus,
  type SopSnapshot,
} from '@capalattice/domain-rules';
import type { SqlExecutor } from './sqlClient';

export interface EvidenceLinkRecord {
  id: string;
  capaId: string;
  sourceType: string;
  sourceKey: string;
  targetType: string;
  targetKey: string;
  relationLabel: string;
  discoveryMode: DiscoveryMode;
  createdAtUtc: string;
}

export interface PolicyEvaluationRecord {
  id: string;
  capaId: string;
  policyPackId: PolicyPackId;
  fromState: CapaFsmState;
  toState: CapaFsmState;
  allowed: boolean;
  violations: PolicyViolation[];
  actorAccountId: string;
  evaluatedAtUtc: string;
}

export interface SandboxSeedRunRecord {
  id: string;
  seedVersion: string;
  scenarioCount: number;
  seededBy: string;
  seededAtUtc: string;
}

export interface RecurrenceSqlAggregateRow {
  componentKey: string;
  failureModeCode: string;
  count30d: number;
  count90d: number;
  maxSeverity: number;
}

export interface RecurrenceAggregatesResult {
  sqlAggregates: RecurrenceSqlAggregateRow[];
  clusters: RecurrenceCluster[];
}

export interface CapaStateUpdates {
  rootCauseSummary?: string;
  containmentSummary?: string;
  voeCriteria?: string;
  voeMinWindowDays?: number;
  voeStartedAtUtc?: string;
  implementerAccountId?: string;
  qaApproverAccountId?: string;
  residualRpn?: number;
  aiAssisted?: boolean;
  expeditedOverrideNote?: string;
  updatedAtUtc?: string;
}

export interface AppendLedgerEventInput {
  id: string;
  capaId: string;
  eventType: LedgerEventType;
  actorAccountId: string;
  payload: Record<string, unknown>;
  recordedAtUtc: string;
}

const MS_PER_DAY = 86_400_000;

function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

function toTinyInt(value: boolean): number {
  return value ? 1 : 0;
}

function toOptionalString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  return undefined;
}

function toOptionalNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function toNumber(value: unknown, fallback = 0): number {
  return toOptionalNumber(value) ?? fallback;
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapCapaRow(row: Record<string, unknown>): CapaRecord {
  return {
    id: String(row.id),
    capaKey: String(row.capa_key),
    jiraIssueId: toOptionalString(row.jira_issue_id),
    jiraIssueKey: toOptionalString(row.jira_issue_key),
    projectKey: String(row.project_key),
    title: String(row.title),
    componentKey: String(row.component_key),
    policyPackId: String(row.policy_pack_id) as PolicyPackId,
    safetyClass: String(row.safety_class) as SafetyClass,
    fsmState: String(row.fsm_state) as CapaFsmState,
    rootCauseSummary: toOptionalString(row.root_cause_summary),
    containmentSummary: toOptionalString(row.containment_summary),
    voeCriteria: toOptionalString(row.voe_criteria),
    voeMinWindowDays: toNumber(row.voe_min_window_days, 30),
    voeStartedAtUtc: toOptionalString(row.voe_started_at_utc),
    investigatorAccountId: String(row.investigator_account_id),
    implementerAccountId: toOptionalString(row.implementer_account_id),
    qaApproverAccountId: toOptionalString(row.qa_approver_account_id),
    initialRpn: toNumber(row.initial_rpn, 1),
    residualRpn: toOptionalNumber(row.residual_rpn),
    aiAssisted: toBool(row.ai_assisted),
    expeditedOverrideNote: toOptionalString(row.expedited_override_note),
    isSandboxSeed: toBool(row.is_sandbox_seed),
    createdAtUtc: String(row.created_at_utc),
    updatedAtUtc: String(row.updated_at_utc),
  };
}

function mapFaultTreeRow(row: Record<string, unknown>): FaultTreeNode {
  return {
    id: String(row.id),
    capaId: String(row.capa_id),
    parentNodeId: toOptionalString(row.parent_node_id),
    nodeCode: String(row.node_code),
    nodeCategory: String(row.node_category) as FaultTreeCategory,
    label: String(row.label),
    isActionable: toBool(row.is_actionable),
    linkedTaskKey: toOptionalString(row.linked_task_key),
    createdAtUtc: String(row.created_at_utc),
  };
}

function mapFmeaRow(row: Record<string, unknown>): FmeaAssessment {
  return {
    id: String(row.id),
    capaId: String(row.capa_id),
    phase: String(row.phase) as 'INITIAL' | 'RESIDUAL',
    failureModeCode: String(row.failure_mode_code),
    severity: toNumber(row.severity, 1),
    occurrence: toNumber(row.occurrence, 1),
    detectability: toNumber(row.detectability, 1),
    rpn: toNumber(row.rpn, 1),
    riskBand: String(row.risk_band) as RiskBand,
    rationale: toOptionalString(row.rationale),
    assessedBy: String(row.assessed_by),
    assessedAtUtc: String(row.assessed_at_utc),
  };
}

function mapNonconformanceRow(row: Record<string, unknown>): NonconformanceEvent {
  return {
    id: String(row.id),
    eventKey: String(row.event_key),
    sourceSystem: String(row.source_system) as NonconformanceEvent['sourceSystem'],
    componentKey: String(row.component_key),
    failureModeCode: String(row.failure_mode_code),
    severity: toNumber(row.severity, 1),
    summary: String(row.summary),
    linkedCapaId: toOptionalString(row.linked_capa_id),
    occurredAtUtc: String(row.occurred_at_utc),
    isSandboxSeed: toBool(row.is_sandbox_seed),
  };
}

function mapEvidenceLinkRow(row: Record<string, unknown>): EvidenceLinkRecord {
  return {
    id: String(row.id),
    capaId: String(row.capa_id),
    sourceType: String(row.source_type),
    sourceKey: String(row.source_key),
    targetType: String(row.target_type),
    targetKey: String(row.target_key),
    relationLabel: String(row.relation_label),
    discoveryMode: String(row.discovery_mode) as DiscoveryMode,
    createdAtUtc: String(row.created_at_utc),
  };
}

function mapSopSnapshotRow(row: Record<string, unknown>): SopSnapshot {
  return {
    id: String(row.id),
    capaId: String(row.capa_id),
    confluencePageId: String(row.confluence_page_id),
    sopCode: String(row.sop_code),
    sopTitle: String(row.sop_title),
    baselineVersion: toNumber(row.baseline_version, 1),
    baselineSha256: String(row.baseline_sha256),
    latestVersion: toNumber(row.latest_version, 1),
    latestSha256: String(row.latest_sha256),
    driftStatus: String(row.drift_status) as SopDriftStatus,
    lastCheckedAtUtc: String(row.last_checked_at_utc),
  };
}

function mapAiProvenanceRow(row: Record<string, unknown>): AiProvenanceAttestation {
  const parsedFiles = safeParseJson<unknown>(row.files_touched_json, []);
  const filesTouched = Array.isArray(parsedFiles)
    ? parsedFiles.map((item) => String(item))
    : [];
  return {
    id: String(row.id),
    capaId: String(row.capa_id),
    jiraIssueKey: toOptionalString(row.jira_issue_key),
    agentName: String(row.agent_name),
    modelId: String(row.model_id),
    promptDigestSha256: String(row.prompt_digest_sha256),
    filesTouched,
    testsPassed: toBool(row.tests_passed),
    summary: String(row.summary),
    submitterAccountId: String(row.submitter_account_id),
    humanReviewerAccountId: toOptionalString(row.human_reviewer_account_id),
    attestedAtUtc: String(row.attested_at_utc),
  };
}

function mapAuditLedgerRow(row: Record<string, unknown>): AuditLedgerEntry {
  const parsedPayload = safeParseJson<unknown>(row.payload_json, {});
  const payload =
    parsedPayload !== null && typeof parsedPayload === 'object' && !Array.isArray(parsedPayload)
      ? (parsedPayload as Record<string, unknown>)
      : {};
  return {
    id: String(row.id),
    capaId: String(row.capa_id),
    seq: toNumber(row.seq, 0),
    eventType: String(row.event_type) as LedgerEventType,
    actorAccountId: String(row.actor_account_id),
    payload,
    prevEntryHash: String(row.prev_entry_hash),
    entryHash: String(row.entry_hash),
    recordedAtUtc: String(row.recorded_at_utc),
  };
}

export class CapaRepository {
  constructor(private readonly executor: SqlExecutor) {}

  async listCapas(projectKey?: string): Promise<CapaRecord[]> {
    if (projectKey && projectKey.trim().length > 0) {
      const result = await this.executor.execute<Record<string, unknown>>(
        `SELECT id, capa_key, jira_issue_id, jira_issue_key, project_key, title, component_key,
                policy_pack_id, safety_class, fsm_state, root_cause_summary, containment_summary,
                voe_criteria, voe_min_window_days, voe_started_at_utc, investigator_account_id,
                implementer_account_id, qa_approver_account_id, initial_rpn, residual_rpn,
                ai_assisted, expedited_override_note, is_sandbox_seed, created_at_utc, updated_at_utc
         FROM capa_records
         WHERE project_key = ?
         ORDER BY updated_at_utc DESC, capa_key ASC`,
        [projectKey.trim()],
      );
      return result.rows.map(mapCapaRow);
    }

    const result = await this.executor.execute<Record<string, unknown>>(
      `SELECT id, capa_key, jira_issue_id, jira_issue_key, project_key, title, component_key,
              policy_pack_id, safety_class, fsm_state, root_cause_summary, containment_summary,
              voe_criteria, voe_min_window_days, voe_started_at_utc, investigator_account_id,
              implementer_account_id, qa_approver_account_id, initial_rpn, residual_rpn,
              ai_assisted, expedited_override_note, is_sandbox_seed, created_at_utc, updated_at_utc
       FROM capa_records
       ORDER BY updated_at_utc DESC, capa_key ASC`,
    );
    return result.rows.map(mapCapaRow);
  }

  async getCapaByKey(capaKey: string): Promise<CapaRecord | null> {
    const result = await this.executor.execute<Record<string, unknown>>(
      `SELECT id, capa_key, jira_issue_id, jira_issue_key, project_key, title, component_key,
              policy_pack_id, safety_class, fsm_state, root_cause_summary, containment_summary,
              voe_criteria, voe_min_window_days, voe_started_at_utc, investigator_account_id,
              implementer_account_id, qa_approver_account_id, initial_rpn, residual_rpn,
              ai_assisted, expedited_override_note, is_sandbox_seed, created_at_utc, updated_at_utc
       FROM capa_records
       WHERE capa_key = ?
       LIMIT 1`,
      [capaKey],
    );
    return result.rows.length > 0 ? mapCapaRow(result.rows[0]) : null;
  }

  async getCapaById(id: string): Promise<CapaRecord | null> {
    const result = await this.executor.execute<Record<string, unknown>>(
      `SELECT id, capa_key, jira_issue_id, jira_issue_key, project_key, title, component_key,
              policy_pack_id, safety_class, fsm_state, root_cause_summary, containment_summary,
              voe_criteria, voe_min_window_days, voe_started_at_utc, investigator_account_id,
              implementer_account_id, qa_approver_account_id, initial_rpn, residual_rpn,
              ai_assisted, expedited_override_note, is_sandbox_seed, created_at_utc, updated_at_utc
       FROM capa_records
       WHERE id = ?
       LIMIT 1`,
      [id],
    );
    return result.rows.length > 0 ? mapCapaRow(result.rows[0]) : null;
  }

  async getCapaByJiraIssueKey(jiraIssueKey: string): Promise<CapaRecord | null> {
    const result = await this.executor.execute<Record<string, unknown>>(
      `SELECT id, capa_key, jira_issue_id, jira_issue_key, project_key, title, component_key,
              policy_pack_id, safety_class, fsm_state, root_cause_summary, containment_summary,
              voe_criteria, voe_min_window_days, voe_started_at_utc, investigator_account_id,
              implementer_account_id, qa_approver_account_id, initial_rpn, residual_rpn,
              ai_assisted, expedited_override_note, is_sandbox_seed, created_at_utc, updated_at_utc
       FROM capa_records
       WHERE jira_issue_key = ?
       LIMIT 1`,
      [jiraIssueKey],
    );
    return result.rows.length > 0 ? mapCapaRow(result.rows[0]) : null;
  }

  async upsertCapa(record: CapaRecord): Promise<CapaRecord> {
    await this.executor.execute(
      `INSERT INTO capa_records (
         id, capa_key, jira_issue_id, jira_issue_key, project_key, title, component_key,
         policy_pack_id, safety_class, fsm_state, root_cause_summary, containment_summary,
         voe_criteria, voe_min_window_days, voe_started_at_utc, investigator_account_id,
         implementer_account_id, qa_approver_account_id, initial_rpn, residual_rpn,
         ai_assisted, expedited_override_note, is_sandbox_seed, created_at_utc, updated_at_utc
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         jira_issue_id = VALUES(jira_issue_id),
         jira_issue_key = VALUES(jira_issue_key),
         project_key = VALUES(project_key),
         title = VALUES(title),
         component_key = VALUES(component_key),
         policy_pack_id = VALUES(policy_pack_id),
         safety_class = VALUES(safety_class),
         fsm_state = VALUES(fsm_state),
         root_cause_summary = VALUES(root_cause_summary),
         containment_summary = VALUES(containment_summary),
         voe_criteria = VALUES(voe_criteria),
         voe_min_window_days = VALUES(voe_min_window_days),
         voe_started_at_utc = VALUES(voe_started_at_utc),
         investigator_account_id = VALUES(investigator_account_id),
         implementer_account_id = VALUES(implementer_account_id),
         qa_approver_account_id = VALUES(qa_approver_account_id),
         initial_rpn = VALUES(initial_rpn),
         residual_rpn = VALUES(residual_rpn),
         ai_assisted = VALUES(ai_assisted),
         expedited_override_note = VALUES(expedited_override_note),
         is_sandbox_seed = VALUES(is_sandbox_seed),
         updated_at_utc = VALUES(updated_at_utc)`,
      [
        record.id,
        record.capaKey,
        record.jiraIssueId ?? null,
        record.jiraIssueKey ?? null,
        record.projectKey,
        record.title,
        record.componentKey,
        record.policyPackId,
        record.safetyClass,
        record.fsmState,
        record.rootCauseSummary ?? null,
        record.containmentSummary ?? null,
        record.voeCriteria ?? null,
        record.voeMinWindowDays,
        record.voeStartedAtUtc ?? null,
        record.investigatorAccountId,
        record.implementerAccountId ?? null,
        record.qaApproverAccountId ?? null,
        record.initialRpn,
        record.residualRpn ?? null,
        toTinyInt(record.aiAssisted),
        record.expeditedOverrideNote ?? null,
        toTinyInt(record.isSandboxSeed),
        record.createdAtUtc,
        record.updatedAtUtc,
      ],
    );
    return record;
  }

  async updateCapaState(
    capaId: string,
    fsmState: CapaFsmState,
    updates: CapaStateUpdates = {},
  ): Promise<CapaRecord | null> {
    const existing = await this.getCapaById(capaId);
    if (!existing) {
      return null;
    }

    const updatedAtUtc = updates.updatedAtUtc ?? new Date().toISOString();
    const setClauses: string[] = ['fsm_state = ?', 'updated_at_utc = ?'];
    const params: unknown[] = [fsmState, updatedAtUtc];

    if (updates.rootCauseSummary !== undefined) {
      setClauses.push('root_cause_summary = ?');
      params.push(updates.rootCauseSummary);
    }
    if (updates.containmentSummary !== undefined) {
      setClauses.push('containment_summary = ?');
      params.push(updates.containmentSummary);
    }
    if (updates.voeCriteria !== undefined) {
      setClauses.push('voe_criteria = ?');
      params.push(updates.voeCriteria);
    }
    if (updates.voeMinWindowDays !== undefined) {
      setClauses.push('voe_min_window_days = ?');
      params.push(updates.voeMinWindowDays);
    }
    if (updates.voeStartedAtUtc !== undefined) {
      setClauses.push('voe_started_at_utc = ?');
      params.push(updates.voeStartedAtUtc);
    }
    if (updates.implementerAccountId !== undefined) {
      setClauses.push('implementer_account_id = ?');
      params.push(updates.implementerAccountId);
    }
    if (updates.qaApproverAccountId !== undefined) {
      setClauses.push('qa_approver_account_id = ?');
      params.push(updates.qaApproverAccountId);
    }
    if (updates.residualRpn !== undefined) {
      setClauses.push('residual_rpn = ?');
      params.push(updates.residualRpn);
    }
    if (updates.aiAssisted !== undefined) {
      setClauses.push('ai_assisted = ?');
      params.push(toTinyInt(updates.aiAssisted));
    }
    if (updates.expeditedOverrideNote !== undefined) {
      setClauses.push('expedited_override_note = ?');
      params.push(updates.expeditedOverrideNote);
    }

    params.push(capaId);
    await this.executor.execute(
      `UPDATE capa_records SET ${setClauses.join(', ')} WHERE id = ?`,
      params,
    );

    return {
      ...existing,
      fsmState,
      rootCauseSummary: updates.rootCauseSummary ?? existing.rootCauseSummary,
      containmentSummary: updates.containmentSummary ?? existing.containmentSummary,
      voeCriteria: updates.voeCriteria ?? existing.voeCriteria,
      voeMinWindowDays: updates.voeMinWindowDays ?? existing.voeMinWindowDays,
      voeStartedAtUtc: updates.voeStartedAtUtc ?? existing.voeStartedAtUtc,
      implementerAccountId: updates.implementerAccountId ?? existing.implementerAccountId,
      qaApproverAccountId: updates.qaApproverAccountId ?? existing.qaApproverAccountId,
      residualRpn: updates.residualRpn ?? existing.residualRpn,
      aiAssisted: updates.aiAssisted ?? existing.aiAssisted,
      expeditedOverrideNote: updates.expeditedOverrideNote ?? existing.expeditedOverrideNote,
      updatedAtUtc,
    };
  }

  async listFaultTreeNodes(capaId: string): Promise<FaultTreeNode[]> {
    const result = await this.executor.execute<Record<string, unknown>>(
      `SELECT id, capa_id, parent_node_id, node_code, node_category, label,
              is_actionable, linked_task_key, created_at_utc
       FROM fault_tree_nodes
       WHERE capa_id = ?
       ORDER BY node_code ASC, created_at_utc ASC`,
      [capaId],
    );
    return result.rows.map(mapFaultTreeRow);
  }

  async replaceFaultTreeNodes(capaId: string, nodes: FaultTreeNode[]): Promise<FaultTreeNode[]> {
    await this.executor.execute(`DELETE FROM fault_tree_nodes WHERE capa_id = ?`, [capaId]);
    for (const node of nodes) {
      await this.executor.execute(
        `INSERT INTO fault_tree_nodes (
           id, capa_id, parent_node_id, node_code, node_category, label,
           is_actionable, linked_task_key, created_at_utc
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          node.id,
          capaId,
          node.parentNodeId ?? null,
          node.nodeCode,
          node.nodeCategory,
          node.label,
          toTinyInt(node.isActionable),
          node.linkedTaskKey ?? null,
          node.createdAtUtc,
        ],
      );
    }
    return nodes.map((node) => ({ ...node, capaId }));
  }

  async listFmeaAssessments(capaId: string): Promise<FmeaAssessment[]> {
    const result = await this.executor.execute<Record<string, unknown>>(
      `SELECT id, capa_id, phase, failure_mode_code, severity, occurrence, detectability,
              rpn, risk_band, rationale, assessed_by, assessed_at_utc
       FROM fmea_assessments
       WHERE capa_id = ?
       ORDER BY assessed_at_utc ASC, phase ASC`,
      [capaId],
    );
    return result.rows.map(mapFmeaRow);
  }

  async addFmeaAssessment(assessment: FmeaAssessment): Promise<FmeaAssessment> {
    await this.executor.execute(
      `INSERT INTO fmea_assessments (
         id, capa_id, phase, failure_mode_code, severity, occurrence, detectability,
         rpn, risk_band, rationale, assessed_by, assessed_at_utc
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         phase = VALUES(phase),
         failure_mode_code = VALUES(failure_mode_code),
         severity = VALUES(severity),
         occurrence = VALUES(occurrence),
         detectability = VALUES(detectability),
         rpn = VALUES(rpn),
         risk_band = VALUES(risk_band),
         rationale = VALUES(rationale),
         assessed_by = VALUES(assessed_by),
         assessed_at_utc = VALUES(assessed_at_utc)`,
      [
        assessment.id,
        assessment.capaId,
        assessment.phase,
        assessment.failureModeCode,
        assessment.severity,
        assessment.occurrence,
        assessment.detectability,
        assessment.rpn,
        assessment.riskBand,
        assessment.rationale ?? null,
        assessment.assessedBy,
        assessment.assessedAtUtc,
      ],
    );
    return assessment;
  }

  async listNonconformanceEvents(): Promise<NonconformanceEvent[]> {
    const result = await this.executor.execute<Record<string, unknown>>(
      `SELECT id, event_key, source_system, component_key, failure_mode_code, severity,
              summary, linked_capa_id, occurred_at_utc, is_sandbox_seed
       FROM nonconformance_events
       ORDER BY occurred_at_utc DESC, event_key ASC`,
    );
    return result.rows.map(mapNonconformanceRow);
  }

  async upsertNonconformanceEvent(event: NonconformanceEvent): Promise<NonconformanceEvent> {
    await this.executor.execute(
      `INSERT INTO nonconformance_events (
         id, event_key, source_system, component_key, failure_mode_code, severity,
         summary, linked_capa_id, occurred_at_utc, is_sandbox_seed
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         source_system = VALUES(source_system),
         component_key = VALUES(component_key),
         failure_mode_code = VALUES(failure_mode_code),
         severity = VALUES(severity),
         summary = VALUES(summary),
         linked_capa_id = VALUES(linked_capa_id),
         occurred_at_utc = VALUES(occurred_at_utc),
         is_sandbox_seed = VALUES(is_sandbox_seed)`,
      [
        event.id,
        event.eventKey,
        event.sourceSystem,
        event.componentKey,
        event.failureModeCode,
        event.severity,
        event.summary,
        event.linkedCapaId ?? null,
        event.occurredAtUtc,
        toTinyInt(event.isSandboxSeed),
      ],
    );
    return event;
  }

  /**
   * Executes a single parameterized SQL aggregation grouped by component and failure mode,
   * then merges with domain-rules detectRecurrenceClusters so eventKeys and escalation
   * thresholds remain 100% deterministic.
   */
  async getRecurrenceAggregates(nowIsoUtc: string): Promise<RecurrenceAggregatesResult> {
    const nowMs = Date.parse(nowIsoUtc);
    if (Number.isNaN(nowMs)) {
      throw new Error(`Invalid nowIsoUtc timestamp: ${nowIsoUtc}`);
    }
    const cutoff30dIso = new Date(nowMs - 30 * MS_PER_DAY).toISOString();
    const cutoff90dIso = new Date(nowMs - 90 * MS_PER_DAY).toISOString();

    const aggResult = await this.executor.execute<Record<string, unknown>>(
      `SELECT component_key,
              failure_mode_code,
              SUM(CASE WHEN occurred_at_utc >= ? AND occurred_at_utc <= ? THEN 1 ELSE 0 END) AS count_30d,
              SUM(CASE WHEN occurred_at_utc >= ? AND occurred_at_utc <= ? THEN 1 ELSE 0 END) AS count_90d,
              MAX(severity) AS max_severity
       FROM nonconformance_events
       GROUP BY component_key, failure_mode_code
       ORDER BY count_30d DESC, max_severity DESC, component_key ASC`,
      [cutoff30dIso, nowIsoUtc, cutoff90dIso, nowIsoUtc],
    );

    const sqlAggregates: RecurrenceSqlAggregateRow[] = aggResult.rows.map((row) => ({
      componentKey: String(row.component_key),
      failureModeCode: String(row.failure_mode_code),
      count30d: toNumber(row.count_30d, 0),
      count90d: toNumber(row.count_90d, 0),
      maxSeverity: toNumber(row.max_severity, 0),
    }));

    const events = await this.listNonconformanceEvents();
    const baseClusters = detectRecurrenceClusters(events, nowIsoUtc);
    const aggMap = new Map<string, RecurrenceSqlAggregateRow>();
    for (const agg of sqlAggregates) {
      aggMap.set(`${agg.componentKey}::${agg.failureModeCode}`, agg);
    }

    const clusters: RecurrenceCluster[] = baseClusters.map((cluster) => {
      const agg = aggMap.get(cluster.clusterKey);
      if (!agg) {
        return cluster;
      }
      return {
        ...cluster,
        count30d: Math.max(cluster.count30d, agg.count30d),
        count90d: Math.max(cluster.count90d, agg.count90d),
        maxSeverity: Math.max(cluster.maxSeverity, agg.maxSeverity),
      };
    });

    return { sqlAggregates, clusters };
  }

  async listEvidenceLinks(capaId: string): Promise<EvidenceLinkRecord[]> {
    const result = await this.executor.execute<Record<string, unknown>>(
      `SELECT id, capa_id, source_type, source_key, target_type, target_key,
              relation_label, discovery_mode, created_at_utc
       FROM evidence_links
       WHERE capa_id = ?
       ORDER BY created_at_utc ASC, id ASC`,
      [capaId],
    );
    return result.rows.map(mapEvidenceLinkRow);
  }

  async upsertEvidenceLink(link: EvidenceLinkRecord): Promise<EvidenceLinkRecord> {
    await this.executor.execute(
      `INSERT INTO evidence_links (
         id, capa_id, source_type, source_key, target_type, target_key,
         relation_label, discovery_mode, created_at_utc
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         source_type = VALUES(source_type),
         source_key = VALUES(source_key),
         target_type = VALUES(target_type),
         target_key = VALUES(target_key),
         relation_label = VALUES(relation_label),
         discovery_mode = VALUES(discovery_mode),
         created_at_utc = VALUES(created_at_utc)`,
      [
        link.id,
        link.capaId,
        link.sourceType,
        link.sourceKey,
        link.targetType,
        link.targetKey,
        link.relationLabel,
        link.discoveryMode,
        link.createdAtUtc,
      ],
    );
    return link;
  }

  async listSopSnapshots(capaId: string): Promise<SopSnapshot[]> {
    const result = await this.executor.execute<Record<string, unknown>>(
      `SELECT id, capa_id, confluence_page_id, sop_code, sop_title, baseline_version,
              baseline_sha256, latest_version, latest_sha256, drift_status, last_checked_at_utc
       FROM sop_snapshots
       WHERE capa_id = ?
       ORDER BY sop_code ASC, confluence_page_id ASC`,
      [capaId],
    );
    return result.rows.map(mapSopSnapshotRow);
  }

  async listSopSnapshotsByPageId(confluencePageId: string): Promise<SopSnapshot[]> {
    const result = await this.executor.execute<Record<string, unknown>>(
      `SELECT id, capa_id, confluence_page_id, sop_code, sop_title, baseline_version,
              baseline_sha256, latest_version, latest_sha256, drift_status, last_checked_at_utc
       FROM sop_snapshots
       WHERE confluence_page_id = ?
       ORDER BY last_checked_at_utc DESC, id ASC`,
      [confluencePageId],
    );
    return result.rows.map(mapSopSnapshotRow);
  }

  async upsertSopSnapshot(snapshot: SopSnapshot): Promise<SopSnapshot> {
    await this.executor.execute(
      `INSERT INTO sop_snapshots (
         id, capa_id, confluence_page_id, sop_code, sop_title, baseline_version,
         baseline_sha256, latest_version, latest_sha256, drift_status, last_checked_at_utc
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         confluence_page_id = VALUES(confluence_page_id),
         sop_code = VALUES(sop_code),
         sop_title = VALUES(sop_title),
         baseline_version = VALUES(baseline_version),
         baseline_sha256 = VALUES(baseline_sha256),
         latest_version = VALUES(latest_version),
         latest_sha256 = VALUES(latest_sha256),
         drift_status = VALUES(drift_status),
         last_checked_at_utc = VALUES(last_checked_at_utc)`,
      [
        snapshot.id,
        snapshot.capaId,
        snapshot.confluencePageId,
        snapshot.sopCode,
        snapshot.sopTitle,
        snapshot.baselineVersion,
        snapshot.baselineSha256,
        snapshot.latestVersion,
        snapshot.latestSha256,
        snapshot.driftStatus,
        snapshot.lastCheckedAtUtc,
      ],
    );
    return snapshot;
  }

  async listAiProvenance(capaId: string): Promise<AiProvenanceAttestation[]> {
    const result = await this.executor.execute<Record<string, unknown>>(
      `SELECT id, capa_id, jira_issue_key, agent_name, model_id, prompt_digest_sha256,
              files_touched_json, tests_passed, summary, submitter_account_id,
              human_reviewer_account_id, attested_at_utc
       FROM ai_provenance_attestations
       WHERE capa_id = ?
       ORDER BY attested_at_utc ASC, id ASC`,
      [capaId],
    );
    return result.rows.map(mapAiProvenanceRow);
  }

  async addAiProvenance(att: AiProvenanceAttestation): Promise<AiProvenanceAttestation> {
    await this.executor.execute(
      `INSERT INTO ai_provenance_attestations (
         id, capa_id, jira_issue_key, agent_name, model_id, prompt_digest_sha256,
         files_touched_json, tests_passed, summary, submitter_account_id,
         human_reviewer_account_id, attested_at_utc
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         jira_issue_key = VALUES(jira_issue_key),
         agent_name = VALUES(agent_name),
         model_id = VALUES(model_id),
         prompt_digest_sha256 = VALUES(prompt_digest_sha256),
         files_touched_json = VALUES(files_touched_json),
         tests_passed = VALUES(tests_passed),
         summary = VALUES(summary),
         submitter_account_id = VALUES(submitter_account_id),
         human_reviewer_account_id = VALUES(human_reviewer_account_id),
         attested_at_utc = VALUES(attested_at_utc)`,
      [
        att.id,
        att.capaId,
        att.jiraIssueKey ?? null,
        att.agentName,
        att.modelId,
        att.promptDigestSha256,
        JSON.stringify(att.filesTouched),
        toTinyInt(att.testsPassed),
        att.summary,
        att.submitterAccountId,
        att.humanReviewerAccountId ?? null,
        att.attestedAtUtc,
      ],
    );
    return att;
  }

  async addPolicyEvaluation(ev: PolicyEvaluationRecord): Promise<PolicyEvaluationRecord> {
    await this.executor.execute(
      `INSERT INTO policy_evaluations (
         id, capa_id, policy_pack_id, from_state, to_state, allowed,
         violations_json, actor_account_id, evaluated_at_utc
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ev.id,
        ev.capaId,
        ev.policyPackId,
        ev.fromState,
        ev.toState,
        toTinyInt(ev.allowed),
        JSON.stringify(ev.violations),
        ev.actorAccountId,
        ev.evaluatedAtUtc,
      ],
    );
    return ev;
  }

  async listAuditLedger(capaId: string): Promise<AuditLedgerEntry[]> {
    const result = await this.executor.execute<Record<string, unknown>>(
      `SELECT id, capa_id, seq, event_type, actor_account_id, payload_json,
              prev_entry_hash, entry_hash, recorded_at_utc
       FROM audit_ledger_entries
       WHERE capa_id = ?
       ORDER BY seq ASC`,
      [capaId],
    );
    return result.rows.map(mapAuditLedgerRow);
  }

  async insertLedgerEntryRaw(entry: AuditLedgerEntry): Promise<AuditLedgerEntry> {
    await this.executor.execute(
      `INSERT INTO audit_ledger_entries (
         id, capa_id, seq, event_type, actor_account_id, payload_json,
         prev_entry_hash, entry_hash, recorded_at_utc
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         event_type = VALUES(event_type),
         actor_account_id = VALUES(actor_account_id),
         payload_json = VALUES(payload_json),
         prev_entry_hash = VALUES(prev_entry_hash),
         entry_hash = VALUES(entry_hash),
         recorded_at_utc = VALUES(recorded_at_utc)`,
      [
        entry.id,
        entry.capaId,
        entry.seq,
        entry.eventType,
        entry.actorAccountId,
        JSON.stringify(entry.payload),
        entry.prevEntryHash,
        entry.entryHash,
        entry.recordedAtUtc,
      ],
    );
    return entry;
  }

  async appendLedgerEvent(input: AppendLedgerEventInput): Promise<AuditLedgerEntry> {
    const latestResult = await this.executor.execute<Record<string, unknown>>(
      `SELECT seq, entry_hash
       FROM audit_ledger_entries
       WHERE capa_id = ?
       ORDER BY seq DESC
       LIMIT 1`,
      [input.capaId],
    );

    const latest = latestResult.rows[0];
    const nextSeq = latest ? toNumber(latest.seq, 0) + 1 : 1;
    const prevEntryHash = latest ? String(latest.entry_hash) : GENESIS_PREV_HASH;

    const entry = createLedgerEntry({
      id: input.id,
      capaId: input.capaId,
      seq: nextSeq,
      eventType: input.eventType,
      actorAccountId: input.actorAccountId,
      payload: input.payload,
      prevEntryHash,
      recordedAtUtc: input.recordedAtUtc,
    });

    await this.insertLedgerEntryRaw(entry);
    return entry;
  }

  async recordSandboxSeedRun(run: SandboxSeedRunRecord): Promise<SandboxSeedRunRecord> {
    await this.executor.execute(
      `INSERT INTO sandbox_seed_runs (
         id, seed_version, scenario_count, seeded_by, seeded_at_utc
       ) VALUES (?, ?, ?, ?, ?)`,
      [run.id, run.seedVersion, run.scenarioCount, run.seededBy, run.seededAtUtc],
    );
    return run;
  }

  async hasSandboxSeed(): Promise<boolean> {
    const result = await this.executor.execute<Record<string, unknown>>(
      `SELECT COUNT(*) AS total FROM sandbox_seed_runs`,
    );
    const total = toNumber(result.rows[0]?.total, 0);
    return total > 0;
  }

  async deleteSandboxData(): Promise<number> {
    const seededCapas = await this.executor.execute<Record<string, unknown>>(
      `SELECT id FROM capa_records WHERE is_sandbox_seed = 1`,
    );
    const capaIds = seededCapas.rows.map((row) => String(row.id));

    let deletedCapas = 0;

    if (capaIds.length > 0) {
      const placeholders = capaIds.map(() => '?').join(', ');
      const childTables = [
        'audit_ledger_entries',
        'policy_evaluations',
        'ai_provenance_attestations',
        'sop_snapshots',
        'evidence_links',
        'fmea_assessments',
        'fault_tree_nodes',
      ];
      for (const table of childTables) {
        await this.executor.execute(
          `DELETE FROM ${table} WHERE capa_id IN (${placeholders})`,
          capaIds,
        );
      }
      const capaDeleteResult = await this.executor.execute(
        `DELETE FROM capa_records WHERE is_sandbox_seed = 1`,
      );
      deletedCapas = capaDeleteResult.affectedRows ?? capaIds.length;
    }

    await this.executor.execute(`DELETE FROM nonconformance_events WHERE is_sandbox_seed = 1`);
    await this.executor.execute(`DELETE FROM sandbox_seed_runs`);

    return deletedCapas;
  }
}
