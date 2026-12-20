import { migrationRunner } from '@forge/sql';
import { assertSingleTidbSafeStatement, type SqlExecutor } from './sqlClient';

export interface SchemaMigration {
  name: string;
  sql: string;
}

/**
 * All 10 idempotent TiDB/MySQL-compatible DDL statements mirroring schema.sql verbatim.
 * Executed strictly one statement per Forge SQL call.
 */
export const SCHEMA_MIGRATIONS: ReadonlyArray<SchemaMigration> = [
  {
    name: 'v001_create_capa_records',
    sql: `CREATE TABLE IF NOT EXISTS capa_records (
    id                      VARCHAR(36)  NOT NULL,
    capa_key                VARCHAR(32)  NOT NULL,
    jira_issue_id           VARCHAR(64)  NULL,
    jira_issue_key          VARCHAR(32)  NULL,
    project_key             VARCHAR(32)  NOT NULL,
    title                   VARCHAR(255) NOT NULL,
    component_key           VARCHAR(96)  NOT NULL,
    policy_pack_id          VARCHAR(64)  NOT NULL,
    safety_class            VARCHAR(16)  NOT NULL DEFAULT 'CLASS_B',
    fsm_state               VARCHAR(40)  NOT NULL DEFAULT 'INITIATED',
    root_cause_summary      TEXT         NULL,
    containment_summary     TEXT         NULL,
    voe_criteria            TEXT         NULL,
    voe_min_window_days     INT          NOT NULL DEFAULT 30,
    voe_started_at_utc      VARCHAR(32)  NULL,
    investigator_account_id VARCHAR(128) NOT NULL,
    implementer_account_id  VARCHAR(128) NULL,
    qa_approver_account_id  VARCHAR(128) NULL,
    initial_rpn             INT          NOT NULL DEFAULT 1,
    residual_rpn            INT          NULL,
    ai_assisted             TINYINT(1)   NOT NULL DEFAULT 0,
    expedited_override_note VARCHAR(512) NULL,
    is_sandbox_seed         TINYINT(1)   NOT NULL DEFAULT 0,
    created_at_utc          VARCHAR(32)  NOT NULL,
    updated_at_utc          VARCHAR(32)  NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_capa_key (capa_key),
    KEY idx_capa_project_state (project_key, fsm_state),
    KEY idx_capa_component (component_key),
    KEY idx_capa_jira_key (jira_issue_key)
)`,
  },
  {
    name: 'v002_create_fault_tree_nodes',
    sql: `CREATE TABLE IF NOT EXISTS fault_tree_nodes (
    id              VARCHAR(36)  NOT NULL,
    capa_id         VARCHAR(36)  NOT NULL,
    parent_node_id  VARCHAR(36)  NULL,
    node_code       VARCHAR(32)  NOT NULL,
    node_category   VARCHAR(32)  NOT NULL,
    label           VARCHAR(255) NOT NULL,
    is_actionable   TINYINT(1)   NOT NULL DEFAULT 0,
    linked_task_key VARCHAR(32)  NULL,
    created_at_utc  VARCHAR(32)  NOT NULL,
    PRIMARY KEY (id),
    KEY idx_ftn_capa (capa_id),
    KEY idx_ftn_parent (parent_node_id)
)`,
  },
  {
    name: 'v003_create_fmea_assessments',
    sql: `CREATE TABLE IF NOT EXISTS fmea_assessments (
    id                VARCHAR(36)  NOT NULL,
    capa_id           VARCHAR(36)  NOT NULL,
    phase             VARCHAR(16)  NOT NULL,
    failure_mode_code VARCHAR(64)  NOT NULL,
    severity          INT          NOT NULL,
    occurrence        INT          NOT NULL,
    detectability     INT          NOT NULL,
    rpn               INT          NOT NULL,
    risk_band         VARCHAR(16)  NOT NULL,
    rationale         VARCHAR(512) NULL,
    assessed_by       VARCHAR(128) NOT NULL,
    assessed_at_utc   VARCHAR(32)  NOT NULL,
    PRIMARY KEY (id),
    KEY idx_fmea_capa_phase (capa_id, phase)
)`,
  },
  {
    name: 'v004_create_nonconformance_events',
    sql: `CREATE TABLE IF NOT EXISTS nonconformance_events (
    id                VARCHAR(36)  NOT NULL,
    event_key         VARCHAR(32)  NOT NULL,
    source_system     VARCHAR(32)  NOT NULL,
    component_key     VARCHAR(96)  NOT NULL,
    failure_mode_code VARCHAR(64)  NOT NULL,
    severity          INT          NOT NULL,
    summary           VARCHAR(255) NOT NULL,
    linked_capa_id    VARCHAR(36)  NULL,
    occurred_at_utc   VARCHAR(32)  NOT NULL,
    is_sandbox_seed   TINYINT(1)   NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uq_nc_event_key (event_key),
    KEY idx_nc_cluster (component_key, failure_mode_code, occurred_at_utc),
    KEY idx_nc_capa (linked_capa_id)
)`,
  },
  {
    name: 'v005_create_evidence_links',
    sql: `CREATE TABLE IF NOT EXISTS evidence_links (
    id              VARCHAR(36)  NOT NULL,
    capa_id         VARCHAR(36)  NOT NULL,
    source_type     VARCHAR(32)  NOT NULL,
    source_key      VARCHAR(128) NOT NULL,
    target_type     VARCHAR(32)  NOT NULL,
    target_key      VARCHAR(128) NOT NULL,
    relation_label  VARCHAR(64)  NOT NULL,
    discovery_mode  VARCHAR(32)  NOT NULL DEFAULT 'teamwork-graph',
    created_at_utc  VARCHAR(32)  NOT NULL,
    PRIMARY KEY (id),
    KEY idx_evl_capa (capa_id)
)`,
  },
  {
    name: 'v006_create_sop_snapshots',
    sql: `CREATE TABLE IF NOT EXISTS sop_snapshots (
    id                   VARCHAR(36)  NOT NULL,
    capa_id              VARCHAR(36)  NOT NULL,
    confluence_page_id   VARCHAR(64)  NOT NULL,
    sop_code             VARCHAR(64)  NOT NULL,
    sop_title            VARCHAR(255) NOT NULL,
    baseline_version     INT          NOT NULL,
    baseline_sha256      CHAR(64)     NOT NULL,
    latest_version       INT          NOT NULL,
    latest_sha256        CHAR(64)     NOT NULL,
    drift_status         VARCHAR(24)  NOT NULL DEFAULT 'SYNCED',
    last_checked_at_utc  VARCHAR(32)  NOT NULL,
    PRIMARY KEY (id),
    KEY idx_sop_capa (capa_id),
    KEY idx_sop_page (confluence_page_id)
)`,
  },
  {
    name: 'v007_create_ai_provenance_attestations',
    sql: `CREATE TABLE IF NOT EXISTS ai_provenance_attestations (
    id                       VARCHAR(36)  NOT NULL,
    capa_id                  VARCHAR(36)  NOT NULL,
    jira_issue_key           VARCHAR(32)  NULL,
    agent_name               VARCHAR(64)  NOT NULL,
    model_id                 VARCHAR(96)  NOT NULL,
    prompt_digest_sha256     CHAR(64)     NOT NULL,
    files_touched_json       TEXT         NOT NULL,
    tests_passed             TINYINT(1)   NOT NULL DEFAULT 0,
    summary                  VARCHAR(512) NOT NULL,
    submitter_account_id     VARCHAR(128) NOT NULL,
    human_reviewer_account_id VARCHAR(128) NULL,
    attested_at_utc          VARCHAR(32)  NOT NULL,
    PRIMARY KEY (id),
    KEY idx_aip_capa (capa_id)
)`,
  },
  {
    name: 'v008_create_policy_evaluations',
    sql: `CREATE TABLE IF NOT EXISTS policy_evaluations (
    id               VARCHAR(36)  NOT NULL,
    capa_id          VARCHAR(36)  NOT NULL,
    policy_pack_id   VARCHAR(64)  NOT NULL,
    from_state       VARCHAR(40)  NOT NULL,
    to_state         VARCHAR(40)  NOT NULL,
    allowed          TINYINT(1)   NOT NULL,
    violations_json  TEXT         NOT NULL,
    actor_account_id VARCHAR(128) NOT NULL,
    evaluated_at_utc VARCHAR(32)  NOT NULL,
    PRIMARY KEY (id),
    KEY idx_pe_capa (capa_id, evaluated_at_utc)
)`,
  },
  {
    name: 'v009_create_audit_ledger_entries',
    sql: `CREATE TABLE IF NOT EXISTS audit_ledger_entries (
    id               VARCHAR(36)  NOT NULL,
    capa_id          VARCHAR(36)  NOT NULL,
    seq              INT          NOT NULL,
    event_type       VARCHAR(48)  NOT NULL,
    actor_account_id VARCHAR(128) NOT NULL,
    payload_json     TEXT         NOT NULL,
    prev_entry_hash  CHAR(64)     NOT NULL,
    entry_hash       CHAR(64)     NOT NULL,
    recorded_at_utc  VARCHAR(32)  NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_ledger_capa_seq (capa_id, seq),
    KEY idx_ledger_capa (capa_id)
)`,
  },
  {
    name: 'v010_create_sandbox_seed_runs',
    sql: `CREATE TABLE IF NOT EXISTS sandbox_seed_runs (
    id              VARCHAR(36)  NOT NULL,
    seed_version    VARCHAR(32)  NOT NULL,
    scenario_count  INT          NOT NULL,
    seeded_by       VARCHAR(128) NOT NULL,
    seeded_at_utc   VARCHAR(32)  NOT NULL,
    PRIMARY KEY (id)
)`,
  },
];

export async function runMigrationsWithExecutor(executor: SqlExecutor): Promise<string[]> {
  const applied: string[] = [];
  for (const migration of SCHEMA_MIGRATIONS) {
    assertSingleTidbSafeStatement(migration.sql);
    if (typeof executor.executeDDL === 'function') {
      await executor.executeDDL(migration.sql);
    } else {
      await executor.execute(migration.sql);
    }
    applied.push(migration.name);
  }
  return applied;
}

export async function runForgeMigrations(): Promise<string[]> {
  for (const migration of SCHEMA_MIGRATIONS) {
    assertSingleTidbSafeStatement(migration.sql);
    migrationRunner.enqueue(migration.name, migration.sql);
  }
  return migrationRunner.run();
}
