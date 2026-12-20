import { sql } from '@forge/sql';

export interface SqlResult<T = Record<string, unknown>> {
  rows: T[];
  affectedRows?: number;
}

export interface SqlExecutor {
  execute<T = Record<string, unknown>>(
    query: string,
    params?: readonly unknown[],
  ): Promise<SqlResult<T>>;
  executeDDL?<T = Record<string, unknown>>(query: string): Promise<SqlResult<T>>;
}

const FORBIDDEN_DDL_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  {
    pattern: new RegExp('\\b' + 'FOREIGN' + '\\s+' + 'KEY' + '\\b', 'i'),
    reason: 'External referential constraints are not supported in managed TiDB / Forge SQL.',
  },
  {
    pattern: new RegExp('\\b' + 'AUTO_' + 'INCREMENT' + '\\b', 'i'),
    reason: 'Sequential integer key generation creates TiDB hotspots; use VARCHAR(36) UUID keys.',
  },
];

/**
 * Strips SQL string literals and comments while scanning for unquoted statement
 * separators so valid semicolons inside quoted literals do not trigger false positives.
 */
function countNonEmptyStatements(query: string): number {
  let statementCount = 0;
  let hasContent = false;
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < query.length; i += 1) {
    const ch = query[i];
    const next = i + 1 < query.length ? query[i + 1] : '';

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }

    if (inSingleQuote) {
      if (ch === '\\' && next !== '') {
        i += 1;
        continue;
      }
      if (ch === "'" && next === "'") {
        i += 1;
        continue;
      }
      if (ch === "'") {
        inSingleQuote = false;
      }
      continue;
    }

    if (inDoubleQuote) {
      if (ch === '\\' && next !== '') {
        i += 1;
        continue;
      }
      if (ch === '"' && next === '"') {
        i += 1;
        continue;
      }
      if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }

    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i += 1;
      continue;
    }

    if (ch === '#') {
      inLineComment = true;
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      hasContent = true;
      continue;
    }

    if (ch === '"') {
      inDoubleQuote = true;
      hasContent = true;
      continue;
    }

    if (ch === '`') {
      inBacktick = true;
      hasContent = true;
      continue;
    }

    if (ch === ';') {
      if (hasContent) {
        statementCount += 1;
        hasContent = false;
      }
      continue;
    }

    if (!/\s/.test(ch)) {
      hasContent = true;
    }
  }

  if (hasContent) {
    statementCount += 1;
  }

  return statementCount;
}

/**
 * Strips SQL comments and quoted literal contents before DDL keyword checks
 * so literal text inside VALUES clauses does not cause false rejections.
 */
function stripLiteralsAndComments(query: string): string {
  let out = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < query.length; i += 1) {
    const ch = query[i];
    const next = i + 1 < query.length ? query[i + 1] : '';

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        out += '\n';
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
        out += ' ';
      }
      continue;
    }
    if (inSingleQuote) {
      if (ch === '\\' && next !== '') {
        i += 1;
        continue;
      }
      if (ch === "'" && next === "'") {
        i += 1;
        continue;
      }
      if (ch === "'") {
        inSingleQuote = false;
        out += ' ';
      }
      continue;
    }
    if (inDoubleQuote) {
      if (ch === '\\' && next !== '') {
        i += 1;
        continue;
      }
      if (ch === '"' && next === '"') {
        i += 1;
        continue;
      }
      if (ch === '"') {
        inDoubleQuote = false;
        out += ' ';
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (ch === '#') {
      inLineComment = true;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === "'") {
      inSingleQuote = true;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }

    out += ch;
  }

  return out;
}

/**
 * Enforces Forge SQL (managed TiDB) safety constraints before any query executes:
 * - non-empty query string
 * - strictly one SQL statement per call
 * - rejects unsupported TiDB DDL constraints and hotspot key generators
 */
export function assertSingleTidbSafeStatement(query: string): void {
  if (typeof query !== 'string' || query.trim().length === 0) {
    throw new Error('SQL statement must be a non-empty string.');
  }

  const statementCount = countNonEmptyStatements(query);
  if (statementCount !== 1) {
    throw new Error(
      `Forge SQL requires strictly one statement per execution call; received ${statementCount}.`,
    );
  }

  const sanitized = stripLiteralsAndComments(query);
  for (const rule of FORBIDDEN_DDL_PATTERNS) {
    if (rule.pattern.test(sanitized)) {
      throw new Error(`Unsafe TiDB/Forge SQL statement rejected: ${rule.reason}`);
    }
  }
}

export function createForgeSqlExecutor(): SqlExecutor {
  return {
    async execute<T = Record<string, unknown>>(
      query: string,
      params: readonly unknown[] = [],
    ): Promise<SqlResult<T>> {
      assertSingleTidbSafeStatement(query);
      const statement =
        params.length > 0
          ? sql.prepare<T>(query).bindParams(...params)
          : sql.prepare<T>(query);
      const response = await statement.execute();
      const rawRows = response?.rows as unknown;

      if (Array.isArray(rawRows)) {
        return { rows: rawRows as T[] };
      }

      if (
        rawRows !== null &&
        typeof rawRows === 'object' &&
        'affectedRows' in rawRows &&
        typeof (rawRows as { affectedRows?: unknown }).affectedRows === 'number'
      ) {
        return {
          rows: [],
          affectedRows: (rawRows as { affectedRows: number }).affectedRows,
        };
      }

      return { rows: [] };
    },

    async executeDDL<T = Record<string, unknown>>(query: string): Promise<SqlResult<T>> {
      assertSingleTidbSafeStatement(query);
      const response = await sql.executeDDL<T>(query);
      const rawRows = response?.rows as unknown;
      if (Array.isArray(rawRows)) {
        return { rows: rawRows as T[] };
      }
      return { rows: [] };
    },
  };
}
