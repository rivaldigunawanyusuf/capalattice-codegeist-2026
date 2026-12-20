/**
 * Forge trigger for avi:jira:updated:issue.
 * Keeps governed CAPA timestamps synced with linked Jira issue updates
 * and appends a tamper-evident audit ledger entry on state changes.
 */

import { randomUUID } from 'node:crypto';
import type { CapaFsmState, CapaRecord } from '@capalattice/domain-rules';
import {
  CapaRepository,
  type AppendLedgerEventInput,
  type CapaStateUpdates,
} from '../db/repositories';
import { createForgeSqlExecutor } from '../db/sqlClient';

export interface JiraIssueUpdatedEvent {
  issue?: {
    id?: string;
    key?: string;
    fields?: {
      status?: {
        name?: string;
      };
      summary?: string;
    };
  };
  atlassianId?: string;
  changelog?: {
    items?: Array<{
      field?: string;
      fromString?: string;
      toString?: string;
    }>;
  };
}

export interface JiraIssueTriggerRepository {
  getCapaByJiraIssueKey(issueKey: string): Promise<CapaRecord | null>;
  updateCapaState(
    capaId: string,
    fsmState: CapaFsmState,
    updates?: CapaStateUpdates,
  ): Promise<CapaRecord | null>;
  appendLedgerEvent(input: AppendLedgerEventInput): Promise<unknown>;
}

export interface JiraIssueTriggerResult {
  handled: boolean;
  capaKey?: string;
  ledgerAppended: boolean;
}

const KNOWN_STATES: ReadonlySet<string> = new Set<CapaFsmState>([
  'INITIATED',
  'CONTAINMENT',
  'ROOT_CAUSE_ANALYSIS',
  'ACTION_PLAN',
  'IMPLEMENTATION',
  'EFFECTIVENESS_VERIFICATION',
  'CLOSED',
]);

function normalizeStatusToFsmState(name: string | undefined): CapaFsmState | undefined {
  if (!name) return undefined;
  const normalized = name
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (KNOWN_STATES.has(normalized)) {
    return normalized as CapaFsmState;
  }
  return undefined;
}

export function createJiraIssueTrigger(
  repo: JiraIssueTriggerRepository,
  nowProvider: () => string = () => new Date().toISOString(),
): (event: JiraIssueUpdatedEvent) => Promise<JiraIssueTriggerResult> {
  return async (event: JiraIssueUpdatedEvent): Promise<JiraIssueTriggerResult> => {
    const issueKey = event.issue?.key?.trim();
    if (!issueKey) {
      return { handled: false, ledgerAppended: false };
    }

    const capa = await repo.getCapaByJiraIssueKey(issueKey);
    if (!capa) {
      return { handled: false, ledgerAppended: false };
    }

    const nowUtc = nowProvider();
    const statusChange = event.changelog?.items?.find(
      (item) => item.field?.toLowerCase() === 'status',
    );
    const mappedNextState = normalizeStatusToFsmState(
      statusChange?.toString ?? event.issue?.fields?.status?.name,
    );
    const targetState: CapaFsmState =
      mappedNextState && mappedNextState !== capa.fsmState ? mappedNextState : capa.fsmState;

    await repo.updateCapaState(capa.id, targetState, { updatedAtUtc: nowUtc });

    let ledgerAppended = false;
    if (statusChange || targetState !== capa.fsmState) {
      await repo.appendLedgerEvent({
        id: randomUUID(),
        capaId: capa.id,
        eventType: 'STATE_TRANSITION',
        actorAccountId: event.atlassianId?.trim() || 'system:jira-trigger',
        payload: {
          source: 'avi:jira:updated:issue',
          jiraIssueKey: issueKey,
          capaKey: capa.capaKey,
          fromStatus: statusChange?.fromString ?? capa.fsmState,
          toStatus: statusChange?.toString ?? targetState,
        },
        recordedAtUtc: nowUtc,
      });
      ledgerAppended = true;
    }

    return {
      handled: true,
      capaKey: capa.capaKey,
      ledgerAppended,
    };
  };
}

let cachedTrigger: ((event: JiraIssueUpdatedEvent) => Promise<JiraIssueTriggerResult>) | null =
  null;

export async function jiraIssueTriggerHandler(
  event: JiraIssueUpdatedEvent,
): Promise<JiraIssueTriggerResult> {
  if (!cachedTrigger) {
    const repo = new CapaRepository(createForgeSqlExecutor());
    cachedTrigger = createJiraIssueTrigger(repo);
  }
  return cachedTrigger(event);
}
