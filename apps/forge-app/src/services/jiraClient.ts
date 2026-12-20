import { asApp, asUser, route, type APIResponse } from '@forge/api';

export type ForgeAuthMode = 'app' | 'user';

export interface JiraProjectSummary {
  id: string;
  key: string;
  name: string;
  projectTypeKey?: string;
}

export interface JiraIssueSummary {
  id: string;
  key: string;
  summary: string;
  description?: string;
  statusName?: string;
  projectKey?: string;
  issueTypeName?: string;
  assigneeAccountId?: string;
  reporterAccountId?: string;
  raw?: Record<string, unknown>;
}

export interface CreateJiraIssueInput {
  projectKey: string;
  issueTypeName: string;
  summary: string;
  description?: string;
  labels?: string[];
}

export interface CreatedJiraIssueRef {
  id: string;
  key: string;
  self?: string;
}

export interface JiraCommentResult {
  id: string;
  body: string;
}

export class JiraClientError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'JiraClientError';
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

function buildAdfDocument(text: string): Record<string, unknown> {
  return {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text,
          },
        ],
      },
    ],
  };
}

function extractTextFromAdf(node: unknown): string {
  if (typeof node === 'string') {
    return node;
  }
  if (!node || typeof node !== 'object') {
    return '';
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.text === 'string') {
    return obj.text;
  }
  if (Array.isArray(obj.content)) {
    return obj.content
      .map((child) => extractTextFromAdf(child))
      .filter((part) => part.length > 0)
      .join(' ')
      .trim();
  }
  return '';
}

export async function getIssue(
  issueKeyOrId: string,
  authMode: ForgeAuthMode = 'app',
): Promise<JiraIssueSummary> {
  const key = issueKeyOrId.trim();
  if (!key) {
    throw new Error('issueKeyOrId must be a non-empty string.');
  }

  const response = await getClient(authMode).requestJira(
    route`/rest/api/3/issue/${key}?fields=summary,description,status,project,issuetype,assignee,reporter`,
    {
      headers: { Accept: 'application/json' },
    },
  );

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new JiraClientError(
      `Failed to fetch Jira issue ${key} (HTTP ${response.status})`,
      response.status,
      detail,
    );
  }

  const data = (await response.json()) as Record<string, unknown>;
  const fields = (data.fields ?? {}) as Record<string, unknown>;
  const status = fields.status as Record<string, unknown> | undefined;
  const project = fields.project as Record<string, unknown> | undefined;
  const issueType = fields.issuetype as Record<string, unknown> | undefined;
  const assignee = fields.assignee as Record<string, unknown> | undefined;
  const reporter = fields.reporter as Record<string, unknown> | undefined;

  return {
    id: String(data.id ?? ''),
    key: String(data.key ?? key),
    summary: typeof fields.summary === 'string' ? fields.summary : '',
    description: fields.description ? extractTextFromAdf(fields.description) : undefined,
    statusName: typeof status?.name === 'string' ? status.name : undefined,
    projectKey: typeof project?.key === 'string' ? project.key : undefined,
    issueTypeName: typeof issueType?.name === 'string' ? issueType.name : undefined,
    assigneeAccountId: typeof assignee?.accountId === 'string' ? assignee.accountId : undefined,
    reporterAccountId: typeof reporter?.accountId === 'string' ? reporter.accountId : undefined,
    raw: data,
  };
}

export async function listProjects(
  authMode: ForgeAuthMode = 'app',
): Promise<JiraProjectSummary[]> {
  const response = await getClient(authMode).requestJira(
    route`/rest/api/3/project/search?maxResults=50`,
    {
      headers: { Accept: 'application/json' },
    },
  );

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new JiraClientError(
      `Failed to list Jira projects (HTTP ${response.status})`,
      response.status,
      detail,
    );
  }

  const payload = (await response.json()) as { values?: Array<Record<string, unknown>> };
  const values = Array.isArray(payload.values) ? payload.values : [];
  return values.map((project) => ({
    id: String(project.id ?? ''),
    key: String(project.key ?? ''),
    name: String(project.name ?? ''),
    projectTypeKey:
      typeof project.projectTypeKey === 'string' ? project.projectTypeKey : undefined,
  }));
}

export async function createIssue(
  input: CreateJiraIssueInput,
  authMode: ForgeAuthMode = 'app',
): Promise<CreatedJiraIssueRef> {
  const fields: Record<string, unknown> = {
    project: { key: input.projectKey.trim() },
    issuetype: { name: input.issueTypeName.trim() },
    summary: input.summary.trim(),
  };

  if (input.description && input.description.trim().length > 0) {
    fields.description = buildAdfDocument(input.description.trim());
  }
  if (input.labels && input.labels.length > 0) {
    fields.labels = input.labels;
  }

  const response = await getClient(authMode).requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new JiraClientError(
      `Failed to create Jira issue in project ${input.projectKey} (HTTP ${response.status})`,
      response.status,
      detail,
    );
  }

  const data = (await response.json()) as Record<string, unknown>;
  return {
    id: String(data.id ?? ''),
    key: String(data.key ?? ''),
    self: typeof data.self === 'string' ? data.self : undefined,
  };
}

export async function addComment(
  issueKeyOrId: string,
  commentText: string,
  authMode: ForgeAuthMode = 'app',
): Promise<JiraCommentResult> {
  const key = issueKeyOrId.trim();
  if (!key) {
    throw new Error('issueKeyOrId must be a non-empty string.');
  }
  const text = commentText.trim();
  if (!text) {
    throw new Error('commentText must be a non-empty string.');
  }

  const response = await getClient(authMode).requestJira(route`/rest/api/3/issue/${key}/comment`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      body: buildAdfDocument(text),
    }),
  });

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new JiraClientError(
      `Failed to add comment to Jira issue ${key} (HTTP ${response.status})`,
      response.status,
      detail,
    );
  }

  const data = (await response.json()) as Record<string, unknown>;
  return {
    id: String(data.id ?? ''),
    body: text,
  };
}
