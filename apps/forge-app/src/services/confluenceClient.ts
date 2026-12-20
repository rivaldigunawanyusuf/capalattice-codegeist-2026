import { asApp, asUser, route, type APIResponse } from '@forge/api';
import type { ForgeAuthMode } from './jiraClient';

export interface ConfluencePage {
  id: string;
  title: string;
  spaceId?: string;
  status?: string;
  version: number;
  storageBody: string;
  webUrl?: string;
}

export interface ConfluenceSpaceSummary {
  id: string;
  key: string;
  name: string;
  type?: string;
  status?: string;
}

export interface CreateConfluencePageInput {
  spaceId: string;
  title: string;
  storageBody: string;
  parentId?: string;
  status?: 'current' | 'draft';
}

export class ConfluenceClientError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'ConfluenceClientError';
  }
}

function getClient(authMode: ForgeAuthMode) {
  return authMode === 'user' ? asUser() : asApp();
}

async function readErrorDetail(response: APIResponse): Promise<string> {
  try {
    return (await response.text()).slice(0, 500);
  } catch {
    return response.statusText || 'unknown error';
  }
}

function mapPagePayload(data: Record<string, unknown>, fallbackId = ''): ConfluencePage {
  const versionObj = data.version as Record<string, unknown> | undefined;
  const bodyObj = data.body as Record<string, unknown> | undefined;
  const storageObj = bodyObj?.storage as Record<string, unknown> | undefined;
  const linksObj = data._links as Record<string, unknown> | undefined;

  const rawVersion = versionObj?.number;
  const version =
    typeof rawVersion === 'number' && Number.isFinite(rawVersion) ? rawVersion : 1;

  return {
    id: String(data.id ?? fallbackId),
    title: typeof data.title === 'string' ? data.title : '',
    spaceId: typeof data.spaceId === 'string' ? data.spaceId : undefined,
    status: typeof data.status === 'string' ? data.status : undefined,
    version,
    storageBody: typeof storageObj?.value === 'string' ? storageObj.value : '',
    webUrl: typeof linksObj?.webui === 'string' ? linksObj.webui : undefined,
  };
}

export async function getPageById(
  pageId: string,
  authMode: ForgeAuthMode = 'app',
): Promise<ConfluencePage> {
  const id = pageId.trim();
  if (!id) {
    throw new Error('pageId must be a non-empty string.');
  }

  const response = await getClient(authMode).requestConfluence(
    route`/wiki/api/v2/pages/${id}?body-format=storage`,
    {
      headers: { Accept: 'application/json' },
    },
  );

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new ConfluenceClientError(
      `Failed to fetch Confluence page ${id} (HTTP ${response.status})`,
      response.status,
      detail,
    );
  }

  const data = (await response.json()) as Record<string, unknown>;
  return mapPagePayload(data, id);
}

export async function listSpaces(
  authMode: ForgeAuthMode = 'app',
): Promise<ConfluenceSpaceSummary[]> {
  const response = await getClient(authMode).requestConfluence(
    route`/wiki/api/v2/spaces?limit=50`,
    {
      headers: { Accept: 'application/json' },
    },
  );

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new ConfluenceClientError(
      `Failed to list Confluence spaces (HTTP ${response.status})`,
      response.status,
      detail,
    );
  }

  const payload = (await response.json()) as { results?: Array<Record<string, unknown>> };
  const results = Array.isArray(payload.results) ? payload.results : [];
  return results.map((space) => ({
    id: String(space.id ?? ''),
    key: String(space.key ?? ''),
    name: String(space.name ?? ''),
    type: typeof space.type === 'string' ? space.type : undefined,
    status: typeof space.status === 'string' ? space.status : undefined,
  }));
}

export async function listSpacesWithPriority(
  authMode: ForgeAuthMode = 'app',
): Promise<ConfluenceSpaceSummary[]> {
  const spaces = await listSpaces(authMode);
  const current = spaces.filter((s) => (s.status ?? 'current') === 'current');
  const pool = current.length > 0 ? current : spaces;
  const globalSpaces = pool.filter((s) => s.type === 'global');
  return globalSpaces.length > 0 ? [...globalSpaces, ...pool.filter((s) => s.type !== 'global')] : pool;
}

export async function createPage(
  input: CreateConfluencePageInput,
  authMode: ForgeAuthMode = 'app',
): Promise<ConfluencePage> {
  const body: Record<string, unknown> = {
    spaceId: input.spaceId.trim(),
    status: input.status ?? 'current',
    title: input.title.trim(),
    body: {
      representation: 'storage',
      value: input.storageBody,
    },
  };

  if (input.parentId && input.parentId.trim().length > 0) {
    body.parentId = input.parentId.trim();
  }

  const response = await getClient(authMode).requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new ConfluenceClientError(
      `Failed to create Confluence page "${input.title}" (HTTP ${response.status}): ${detail}`,
      response.status,
      detail,
    );
  }

  const data = (await response.json()) as Record<string, unknown>;
  return mapPagePayload(data);
}
