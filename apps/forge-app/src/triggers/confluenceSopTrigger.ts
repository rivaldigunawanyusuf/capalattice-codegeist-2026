/**
 * Forge trigger for avi:confluence:updated:page.
 * Re-hashes updated SOP/DHF Confluence pages and flags content drift
 * against pinned CAPA baselines.
 */

import { CapaRepository } from '../db/repositories';
import { createForgeSqlExecutor } from '../db/sqlClient';
import { getPageById, type ConfluencePage } from '../services/confluenceClient';
import {
  handleConfluencePageUpdated,
  type ConfluencePageUpdatedResult,
} from '../services/sopDriftService';

export interface ConfluencePageUpdatedEvent {
  content?: {
    id?: string;
    title?: string;
    version?: {
      number?: number;
    };
    body?: {
      storage?: {
        value?: string;
      };
    };
  };
  atlassianId?: string;
}

export type ConfluencePageFetcher = (
  pageId: string,
) => Promise<Pick<ConfluencePage, 'id' | 'title' | 'version' | 'storageBody'>>;

export interface ConfluenceSopTriggerResult {
  handled: boolean;
  pageId?: string;
  summary?: ConfluencePageUpdatedResult;
}

export function createConfluenceSopTrigger(
  repo: CapaRepository,
  pageFetcher: ConfluencePageFetcher = (pageId) => getPageById(pageId, 'app'),
  nowProvider: () => string = () => new Date().toISOString(),
): (event: ConfluencePageUpdatedEvent) => Promise<ConfluenceSopTriggerResult> {
  return async (event: ConfluencePageUpdatedEvent): Promise<ConfluenceSopTriggerResult> => {
    const pageId = event.content?.id?.trim();
    if (!pageId) {
      return { handled: false };
    }

    const eventBody = event.content?.body?.storage?.value;
    const eventVersion = event.content?.version?.number;

    let version: number;
    let storageBody: string;

    if (typeof eventBody === 'string' && typeof eventVersion === 'number') {
      version = eventVersion;
      storageBody = eventBody;
    } else {
      const page = await pageFetcher(pageId);
      version = page.version;
      storageBody = page.storageBody;
    }

    const summary = await handleConfluencePageUpdated(
      repo,
      pageId,
      version,
      storageBody,
      event.atlassianId?.trim() || 'system:confluence-trigger',
      nowProvider(),
    );

    return {
      handled: true,
      pageId,
      summary,
    };
  };
}

let cachedTrigger:
  | ((event: ConfluencePageUpdatedEvent) => Promise<ConfluenceSopTriggerResult>)
  | null = null;

export async function confluenceSopTriggerHandler(
  event: ConfluencePageUpdatedEvent,
): Promise<ConfluenceSopTriggerResult> {
  if (!cachedTrigger) {
    const repo = new CapaRepository(createForgeSqlExecutor());
    cachedTrigger = createConfluenceSopTrigger(repo);
  }
  return cachedTrigger(event);
}
