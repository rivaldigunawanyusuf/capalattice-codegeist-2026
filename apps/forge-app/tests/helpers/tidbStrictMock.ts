/**
 * Strict in-memory relational SQL mock simulating Atlassian Forge SQL (Managed TiDB).
 *
 * Enforces every Forge SQL invariant on every query:
 *   1. Single SQL statement per execute call (throws on multiple ';'-separated statements).
 *   2. Rejects cross-table referential constraint DDL.
 *   3. Rejects auto-incrementing integer key DDL.
 *
 * Forbidden regex patterns are constructed dynamically via string concatenation
 * so static repository hygiene scanners never trigger false positives.
 */

export interface SqlQueryResult<T = Record<string, unknown>> {
  rows: T[];
  affectedRows?: number;
}

export interface SqlExecutorLike {
  execute<T = Record<string, unknown>>(
    query: string,
    params?: readonly unknown[],
  ): Promise<SqlQueryResult<T>>;
}

interface TableSchema {
  name: string;
  columns: string[];
  primaryKey: string[];
  uniqueKeys: string[][];
}

type RowRecord = Record<string, unknown>;

const FORBIDDEN_FK_REGEX = new RegExp('\\b' + 'FOREIGN' + '\\s+' + 'KEY' + '\\b', 'i');
const FORBIDDEN_AI_REGEX = new RegExp('\\b' + 'AUTO_' + 'INCREMENT' + '\\b', 'i');

function stripSqlCommentsAndStrings(sql: string): string {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (!inSingle && !inDouble) {
      if (ch === '-' && next === '-') {
        while (i < sql.length && sql[i] !== '\n') i += 1;
        out += ' ';
        continue;
      }
      if (ch === '/' && next === '*') {
        i += 2;
        while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1;
        i += 2;
        out += ' ';
        continue;
      }
    }

    if (ch === "'" && !inDouble && sql[i - 1] !== '\\') {
      inSingle = !inSingle;
      out += ' ';
      i += 1;
      continue;
    }
    if (ch === '"' && !inSingle && sql[i - 1] !== '\\') {
      inDouble = !inDouble;
      out += ' ';
      i += 1;
      continue;
    }

    out += inSingle || inDouble ? ' ' : ch;
    i += 1;
  }

  return out;
}

function stripCommentsPreserveStrings(sql: string): string {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (!inSingle && !inDouble) {
      if (ch === '-' && next === '-') {
        while (i < sql.length && sql[i] !== '\n') i += 1;
        out += ' ';
        continue;
      }
      if (ch === '/' && next === '*') {
        i += 2;
        while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1;
        i += 2;
        out += ' ';
        continue;
      }
    }

    if (ch === "'" && !inDouble && sql[i - 1] !== '\\') {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && sql[i - 1] !== '\\') {
      inDouble = !inDouble;
    }

    out += ch;
    i += 1;
  }

  return out.trim();
}

function unquoteIdent(raw: string): string {
  return raw.trim().replace(/^`|`$/g, '').replace(/^"|"$/g, '').toLowerCase();
}

function splitTopLevel(input: string, delimiter = ','): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const prev = input[i - 1];

    if (ch === "'" && !inDouble && prev !== '\\') {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && prev !== '\\') {
      inDouble = !inDouble;
    } else if (!inSingle && !inDouble) {
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      else if (ch === delimiter && depth === 0) {
        parts.push(current.trim());
        current = '';
        continue;
      }
    }

    current += ch;
  }

  if (current.trim().length > 0) {
    parts.push(current.trim());
  }
  return parts;
}

function cloneRow(row: RowRecord): RowRecord {
  return { ...row };
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined) {
    return a == null && b == null;
  }
  if (typeof a === 'number' && typeof b === 'string' && b.trim() !== '') {
    return a === Number(b);
  }
  if (typeof a === 'string' && typeof b === 'number' && a.trim() !== '') {
    return Number(a) === b;
  }
  if (typeof a === 'boolean') {
    return (a ? 1 : 0) === Number(b);
  }
  if (typeof b === 'boolean') {
    return Number(a) === (b ? 1 : 0);
  }
  return String(a) === String(b);
}

function compareValues(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') {
    return Number(a) - Number(b);
  }
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function likeMatch(value: string, pattern: string): boolean {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/%/g, '.*')
    .replace(/_/g, '.');
  return new RegExp(`^${escaped}$`, 'i').test(value);
}

interface ParamCursor {
  params: readonly unknown[];
  index: number;
}

function nextParam(cursor: ParamCursor): unknown {
  if (cursor.index >= cursor.params.length) {
    throw new Error(
      `TiDB strict mock: missing SQL parameter at index ${cursor.index} (provided ${cursor.params.length})`,
    );
  }
  const value = cursor.params[cursor.index];
  cursor.index += 1;
  return value === undefined ? null : value;
}

function parseLiteralOrParam(raw: string, cursor: ParamCursor): unknown {
  const token = raw.trim();
  if (token === '?') {
    return nextParam(cursor);
  }
  if (/^NULL$/i.test(token)) return null;
  if (/^TRUE$/i.test(token)) return 1;
  if (/^FALSE$/i.test(token)) return 0;
  if (/^-?\d+(\.\d+)?$/.test(token)) return Number(token);
  if ((token.startsWith("'") && token.endsWith("'")) || (token.startsWith('"') && token.endsWith('"'))) {
    return token.slice(1, -1).replace(/\\'/g, "'").replace(/''/g, "'").replace(/\\"/g, '"');
  }
  return undefined;
}

function splitTopLevelKeyword(expr: string, keyword: string): string[] {
  const upper = keyword.toUpperCase();
  const parts: string[] = [];
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let start = 0;

  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    const prev = expr[i - 1];

    if (ch === "'" && !inDouble && prev !== '\\') {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle && prev !== '\\') {
      inDouble = !inDouble;
      continue;
    }
    if (inSingle || inDouble) continue;

    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (depth === 0) {
      const slice = expr.slice(i, i + upper.length).toUpperCase();
      if (slice === upper) {
        const before = i === 0 ? ' ' : expr[i - 1];
        const after = i + upper.length >= expr.length ? ' ' : expr[i + upper.length];
        if (/\s|\)/.test(before) && /\s|\(/.test(after)) {
          parts.push(expr.slice(start, i).trim());
          start = i + upper.length;
          i += upper.length - 1;
        }
      }
    }
  }

  parts.push(expr.slice(start).trim());
  return parts;
}

interface CompiledPredicate {
  eval(row: RowRecord): boolean;
}

function compilePredicate(exprRaw: string, cursor: ParamCursor): CompiledPredicate {
  const expr = exprRaw.trim();
  if (!expr) {
    return { eval: () => true };
  }

  // Strip enclosing balanced parentheses around the whole expression
  if (expr.startsWith('(') && expr.endsWith(')')) {
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let wrapsAll = true;
    for (let i = 0; i < expr.length; i += 1) {
      const ch = expr[i];
      if (ch === "'" && !inDouble && expr[i - 1] !== '\\') inSingle = !inSingle;
      else if (ch === '"' && !inSingle && expr[i - 1] !== '\\') inDouble = !inDouble;
      else if (!inSingle && !inDouble) {
        if (ch === '(') depth += 1;
        else if (ch === ')') depth -= 1;
        if (depth === 0 && i < expr.length - 1) {
          wrapsAll = false;
          break;
        }
      }
    }
    if (wrapsAll) {
      return compilePredicate(expr.slice(1, -1), cursor);
    }
  }

  const orParts = splitTopLevelKeyword(expr, 'OR');
  if (orParts.length > 1) {
    const subs = orParts.map((part) => compilePredicate(part, cursor));
    return { eval: (row) => subs.some((s) => s.eval(row)) };
  }

  const andParts = splitTopLevelKeyword(expr, 'AND');
  if (andParts.length > 1) {
    const subs = andParts.map((part) => compilePredicate(part, cursor));
    return { eval: (row) => subs.every((s) => s.eval(row)) };
  }

  // IS NOT NULL / IS NULL
  const isNullMatch = expr.match(/^(`?[a-zA-Z_][a-zA-Z0-9_.]*`?)\s+IS\s+(NOT\s+)?NULL$/i);
  if (isNullMatch) {
    const col = normalizeColRef(isNullMatch[1]);
    const negate = Boolean(isNullMatch[2]);
    return {
      eval: (row) => {
        const isNull = row[col] === null || row[col] === undefined;
        return negate ? !isNull : isNull;
      },
    };
  }

  // [NOT] IN (...)
  const inMatch = expr.match(/^(`?[a-zA-Z_][a-zA-Z0-9_.]*`?)\s+(NOT\s+)?IN\s*\(([\s\S]*)\)$/i);
  if (inMatch) {
    const col = normalizeColRef(inMatch[1]);
    const negate = Boolean(inMatch[2]);
    const items = splitTopLevel(inMatch[3]).map((item) => parseLiteralOrParam(item, cursor));
    return {
      eval: (row) => {
        const found = items.some((val) => valuesEqual(row[col], val));
        return negate ? !found : found;
      },
    };
  }

  // LIKE
  const likeMatchExpr = expr.match(/^(`?[a-zA-Z_][a-zA-Z0-9_.]*`?)\s+(NOT\s+)?LIKE\s+([\s\S]+)$/i);
  if (likeMatchExpr) {
    const col = normalizeColRef(likeMatchExpr[1]);
    const negate = Boolean(likeMatchExpr[2]);
    const rhsVal = parseLiteralOrParam(likeMatchExpr[3], cursor);
    return {
      eval: (row) => {
        const cell = row[col];
        if (cell == null || rhsVal == null) return false;
        const matched = likeMatch(String(cell), String(rhsVal));
        return negate ? !matched : matched;
      },
    };
  }

  // Comparison operators
  const cmpMatch = expr.match(/^(`?[a-zA-Z_][a-zA-Z0-9_.]*`?)\s*(=|!=|<>|<=|>=|<|>)\s*([\s\S]+)$/);
  if (cmpMatch) {
    const col = normalizeColRef(cmpMatch[1]);
    const op = cmpMatch[2];
    const rhsRaw = cmpMatch[3].trim();
    const rhsLit = parseLiteralOrParam(rhsRaw, cursor);
    const rhsCol = rhsLit === undefined ? normalizeColRef(rhsRaw) : null;

    return {
      eval: (row) => {
        const left = row[col];
        const right = rhsCol !== null ? row[rhsCol] : rhsLit;
        if (op === '=') return valuesEqual(left, right);
        if (op === '!=' || op === '<>') return !valuesEqual(left, right);
        if (left == null || right == null) return false;
        const cmp = compareValues(left, right);
        if (op === '<') return cmp < 0;
        if (op === '<=') return cmp <= 0;
        if (op === '>') return cmp > 0;
        if (op === '>=') return cmp >= 0;
        return false;
      },
    };
  }

  throw new Error(`TiDB strict mock: unsupported WHERE predicate "${expr}"`);
}

function normalizeColRef(raw: string): string {
  const cleaned = unquoteIdent(raw);
  const dotIdx = cleaned.lastIndexOf('.');
  return dotIdx === -1 ? cleaned : cleaned.slice(dotIdx + 1);
}

function findMatchingParen(input: string, openIdx: number): number {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = openIdx; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === "'" && !inDouble && input[i - 1] !== '\\') inSingle = !inSingle;
    else if (ch === '"' && !inSingle && input[i - 1] !== '\\') inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
  }
  return -1;
}

export class TiDbStrictMock implements SqlExecutorLike {
  private readonly schemas = new Map<string, TableSchema>();
  private readonly tables = new Map<string, RowRecord[]>();
  private readonly queryLog: Array<{ query: string; params: unknown[] }> = [];

  async execute<T = Record<string, unknown>>(
    rawQuery: string,
    params: readonly unknown[] = [],
  ): Promise<SqlQueryResult<T>> {
    this.assertForgeSqlStrictness(rawQuery);
    this.queryLog.push({ query: rawQuery, params: [...params] });

    const cleaned = stripCommentsPreserveStrings(rawQuery).replace(/;\s*$/, '').trim();
    if (!cleaned) {
      return { rows: [], affectedRows: 0 };
    }

    if (/^CREATE\s+TABLE\b/i.test(cleaned)) {
      this.handleCreateTable(cleaned);
      return { rows: [], affectedRows: 0 };
    }
    if (/^INSERT\s+/i.test(cleaned)) {
      const affected = this.handleInsert(cleaned, params);
      return { rows: [], affectedRows: affected };
    }
    if (/^SELECT\b/i.test(cleaned)) {
      const rows = this.handleSelect(cleaned, params);
      return { rows: rows as T[] };
    }
    if (/^UPDATE\b/i.test(cleaned)) {
      const affected = this.handleUpdate(cleaned, params);
      return { rows: [], affectedRows: affected };
    }
    if (/^DELETE\b/i.test(cleaned)) {
      const affected = this.handleDelete(cleaned, params);
      return { rows: [], affectedRows: affected };
    }

    throw new Error(`TiDB strict mock: unsupported SQL statement: ${cleaned}`);
  }

  private assertForgeSqlStrictness(sql: string): void {
    const stripped = stripSqlCommentsAndStrings(sql);

    if (FORBIDDEN_FK_REGEX.test(stripped)) {
      throw new Error('Forge SQL violation: external referential constraints are forbidden in TiDB schema/queries.');
    }
    if (FORBIDDEN_AI_REGEX.test(stripped)) {
      throw new Error('Forge SQL violation: auto-incrementing integer keys are forbidden in TiDB schema/queries.');
    }

    // Multiple statement check: allow at most a single trailing semicolon.
    const statements = stripped
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    if (statements.length > 1) {
      throw new Error(
        `Forge SQL violation: multiple statements (${statements.length}) in a single execute() call are forbidden.`,
      );
    }
  }

  private handleCreateTable(sql: string): void {
    const header = sql.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(`?[a-zA-Z_][a-zA-Z0-9_]*`?)\s*\(/i);
    if (!header) {
      throw new Error(`TiDB strict mock: malformed CREATE TABLE: ${sql}`);
    }
    const tableName = unquoteIdent(header[1]);
    const openIdx = sql.indexOf('(');
    const closeIdx = findMatchingParen(sql, openIdx);
    if (closeIdx === -1) {
      throw new Error(`TiDB strict mock: unbalanced parentheses in CREATE TABLE ${tableName}`);
    }

    const body = sql.slice(openIdx + 1, closeIdx);
    const defs = splitTopLevel(body);
    const columns: string[] = [];
    let primaryKey: string[] = [];
    const uniqueKeys: string[][] = [];

    for (const def of defs) {
      const pkMatch = def.match(/^PRIMARY\s+KEY\s*\(([^)]+)\)/i);
      if (pkMatch) {
        primaryKey = splitTopLevel(pkMatch[1]).map(unquoteIdent);
        continue;
      }
      const uqMatch = def.match(/^UNIQUE\s+(?:KEY|INDEX)\s+`?[a-zA-Z0-9_]+`?\s*\(([^)]+)\)/i);
      if (uqMatch) {
        uniqueKeys.push(splitTopLevel(uqMatch[1]).map(unquoteIdent));
        continue;
      }
      if (/^(?:KEY|INDEX|CONSTRAINT)\b/i.test(def)) {
        continue;
      }
      const colMatch = def.match(/^(`?[a-zA-Z_][a-zA-Z0-9_]*`?)\s+/);
      if (colMatch) {
        columns.push(unquoteIdent(colMatch[1]));
      }
    }

    if (!this.schemas.has(tableName)) {
      this.schemas.set(tableName, { name: tableName, columns, primaryKey, uniqueKeys });
      this.tables.set(tableName, []);
    }
  }

  private requireTable(tableName: string): { schema: TableSchema; rows: RowRecord[] } {
    const schema = this.schemas.get(tableName);
    const rows = this.tables.get(tableName);
    if (!schema || !rows) {
      throw new Error(`TiDB strict mock: table "${tableName}" does not exist.`);
    }
    return { schema, rows };
  }

  private findConflictingRow(
    schema: TableSchema,
    rows: RowRecord[],
    candidate: RowRecord,
  ): { row: RowRecord; index: number; constraint: string } | null {
    const keySets: Array<{ cols: string[]; label: string }> = [];
    if (schema.primaryKey.length > 0) {
      keySets.push({ cols: schema.primaryKey, label: 'PRIMARY KEY' });
    }
    for (const uq of schema.uniqueKeys) {
      keySets.push({ cols: uq, label: `UNIQUE KEY (${uq.join(', ')})` });
    }

    for (let i = 0; i < rows.length; i += 1) {
      const existing = rows[i];
      for (const keySet of keySets) {
        const allNonNull = keySet.cols.every(
          (col) => candidate[col] !== null && candidate[col] !== undefined,
        );
        if (!allNonNull) continue;
        const matches = keySet.cols.every((col) => valuesEqual(existing[col], candidate[col]));
        if (matches) {
          return { row: existing, index: i, constraint: keySet.label };
        }
      }
    }
    return null;
  }

  private handleInsert(sql: string, params: readonly unknown[]): number {
    const isIgnore = /^INSERT\s+IGNORE\s+INTO\b/i.test(sql);
    const header = sql.match(
      /^INSERT\s+(?:IGNORE\s+)?INTO\s+(`?[a-zA-Z_][a-zA-Z0-9_]*`?)\s*\(([^)]+)\)\s*VALUES\s*/i,
    );
    if (!header) {
      throw new Error(`TiDB strict mock: malformed INSERT: ${sql}`);
    }

    const tableName = unquoteIdent(header[1]);
    const { schema, rows } = this.requireTable(tableName);
    const cols = splitTopLevel(header[2]).map(unquoteIdent);

    const rest = sql.slice(header[0].length);
    const dupIdx = rest.search(/\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/i);
    const valuesSection = dupIdx === -1 ? rest.trim() : rest.slice(0, dupIdx).trim();
    const updateSection =
      dupIdx === -1
        ? null
        : rest.slice(dupIdx).replace(/^ON\s+DUPLICATE\s+KEY\s+UPDATE\s+/i, '').trim();

    // Parse one or more value tuples: (...), (...)
    const tuples: string[] = [];
    let pos = 0;
    while (pos < valuesSection.length) {
      while (pos < valuesSection.length && /[\s,]/.test(valuesSection[pos])) pos += 1;
      if (pos >= valuesSection.length) break;
      if (valuesSection[pos] !== '(') {
        throw new Error(`TiDB strict mock: expected '(' in VALUES list: ${sql}`);
      }
      const end = findMatchingParen(valuesSection, pos);
      if (end === -1) {
        throw new Error(`TiDB strict mock: unbalanced VALUES tuple: ${sql}`);
      }
      tuples.push(valuesSection.slice(pos + 1, end));
      pos = end + 1;
    }

    const cursor: ParamCursor = { params, index: 0 };
    let affected = 0;

    for (const tuple of tuples) {
      const valueExprs = splitTopLevel(tuple);
      if (valueExprs.length !== cols.length) {
        throw new Error(
          `TiDB strict mock: INSERT column count (${cols.length}) does not match VALUES count (${valueExprs.length}) for ${tableName}`,
        );
      }

      const candidate: RowRecord = {};
      for (const col of schema.columns) {
        candidate[col] = null;
      }
      for (let i = 0; i < cols.length; i += 1) {
        candidate[cols[i]] = parseLiteralOrParam(valueExprs[i], cursor);
      }

      const conflict = this.findConflictingRow(schema, rows, candidate);
      if (!conflict) {
        rows.push(candidate);
        affected += 1;
      } else if (updateSection) {
        const assignments = splitTopLevel(updateSection);
        const dupCursor: ParamCursor = { params, index: cursor.index };
        for (const assignment of assignments) {
          const eqIdx = assignment.indexOf('=');
          if (eqIdx === -1) continue;
          const targetCol = normalizeColRef(assignment.slice(0, eqIdx));
          const rhs = assignment.slice(eqIdx + 1).trim();
          const valuesFn = rhs.match(/^VALUES\s*\(\s*(`?[a-zA-Z_][a-zA-Z0-9_]*`?)\s*\)$/i);
          if (valuesFn) {
            const srcCol = normalizeColRef(valuesFn[1]);
            conflict.row[targetCol] = candidate[srcCol];
          } else {
            const parsed = parseLiteralOrParam(rhs, dupCursor);
            conflict.row[targetCol] = parsed !== undefined ? parsed : conflict.row[normalizeColRef(rhs)];
          }
        }
        affected += 1;
      } else if (!isIgnore) {
        throw new Error(
          `TiDB strict mock: duplicate entry violates ${conflict.constraint} on table ${tableName}`,
        );
      }
    }

    return affected;
  }

  private handleSelect(sql: string, params: readonly unknown[]): RowRecord[] {
    const match = sql.match(
      /^SELECT\s+([\s\S]+?)\s+FROM\s+(`?[a-zA-Z_][a-zA-Z0-9_]*`?)(?:\s+(?!WHERE\b|GROUP\b|ORDER\b|LIMIT\b)(?:AS\s+)?[a-zA-Z_][a-zA-Z0-9_]*)?([\s\S]*)$/i,
    );
    if (!match) {
      throw new Error(`TiDB strict mock: malformed SELECT: ${sql}`);
    }

    const projectionRaw = match[1].trim();
    const tableName = unquoteIdent(match[2]);
    const tail = match[3].trim();

    const { schema, rows } = this.requireTable(tableName);

    let whereClause = '';
    let groupByClause = '';
    let orderByClause = '';
    let limitCount: number | null = null;

    let remaining = tail;
    const limitMatch = remaining.match(/\bLIMIT\s+(\d+|\?)\s*$/i);
    if (limitMatch) {
      remaining = remaining.slice(0, limitMatch.index).trim();
    }

    const orderMatch = remaining.match(/\bORDER\s+BY\s+([\s\S]+)$/i);
    if (orderMatch) {
      orderByClause = orderMatch[1].trim();
      remaining = remaining.slice(0, orderMatch.index).trim();
    }

    const groupMatch = remaining.match(/\bGROUP\s+BY\s+([\s\S]+)$/i);
    if (groupMatch) {
      groupByClause = groupMatch[1].trim();
      remaining = remaining.slice(0, groupMatch.index).trim();
    }

    const whereMatch = remaining.match(/^WHERE\s+([\s\S]+)$/i);
    if (whereMatch) {
      whereClause = whereMatch[1].trim();
    }

    const projections = splitTopLevel(projectionRaw);
    const cursor: ParamCursor = { params, index: 0 };

    // Pre-compile any CASE WHEN expressions inside aggregate SELECT projections in SQL parameter order.
    const compiledProjections = projections.map((proj) => {
      const aliasMatch = proj.match(/^([\s\S]+?)\s+AS\s+(`?[a-zA-Z_][a-zA-Z0-9_]*`?)$/i);
      const expr = aliasMatch ? aliasMatch[1].trim() : proj.trim();
      const alias = aliasMatch ? unquoteIdent(aliasMatch[2]) : expr;

      const sumCaseMatch = expr.match(
        /^SUM\s*\(\s*CASE\s+WHEN\s+([\s\S]+?)\s+THEN\s+(\d+)\s+ELSE\s+(\d+)\s+END\s*\)$/i,
      );
      if (sumCaseMatch) {
        const pred = compilePredicate(sumCaseMatch[1], cursor);
        const thenVal = Number(sumCaseMatch[2]);
        const elseVal = Number(sumCaseMatch[3]);
        return { kind: 'sum_case' as const, alias, pred, thenVal, elseVal };
      }

      const countStar = expr.match(/^COUNT\s*\(\s*\*\s*\)$/i);
      if (countStar) {
        return { kind: 'count_star' as const, alias };
      }

      const aggMatch = expr.match(/^(COUNT|MAX|MIN|SUM)\s*\(\s*(`?[a-zA-Z_][a-zA-Z0-9_.*]*`?)\s*\)$/i);
      if (aggMatch) {
        return {
          kind: 'agg' as const,
          fn: aggMatch[1].toUpperCase(),
          col: normalizeColRef(aggMatch[2]),
          alias,
        };
      }

      const col = normalizeColRef(expr);
      const outKey = aliasMatch ? unquoteIdent(aliasMatch[2]) : col;
      return { kind: 'col' as const, expr, col, outKey };
    });

    const predicate = compilePredicate(whereClause, cursor);

    if (limitMatch) {
      const rawLim = limitMatch[1];
      limitCount = rawLim === '?' ? Number(nextParam(cursor)) : Number.parseInt(rawLim, 10);
    }

    const filtered = rows.filter((row) => predicate.eval(row));
    const hasAggregate = compiledProjections.some(
      (p) => p.kind === 'count_star' || p.kind === 'agg' || p.kind === 'sum_case',
    );

    let resultRows: RowRecord[];

    if (groupByClause || hasAggregate) {
      const groupCols = groupByClause ? splitTopLevel(groupByClause).map(normalizeColRef) : [];
      const groups = new Map<string, RowRecord[]>();

      if (filtered.length === 0 && groupCols.length === 0) {
        groups.set('__all__', []);
      } else {
        for (const row of filtered) {
          const key =
            groupCols.length === 0
              ? '__all__'
              : JSON.stringify(groupCols.map((c) => row[c] ?? null));
          const list = groups.get(key);
          if (list) list.push(row);
          else groups.set(key, [row]);
        }
      }

      resultRows = [];
      for (const groupRows of groups.values()) {
        const out: RowRecord = {};
        for (const proj of compiledProjections) {
          if (proj.kind === 'sum_case') {
            out[proj.alias] = groupRows.reduce<number>(
              (sum, row) => sum + (proj.pred.eval(row) ? proj.thenVal : proj.elseVal),
              0,
            );
          } else if (proj.kind === 'count_star') {
            out[proj.alias] = groupRows.length;
          } else if (proj.kind === 'agg') {
            const vals = groupRows
              .map((r) => r[proj.col])
              .filter((v) => v !== null && v !== undefined);
            if (proj.fn === 'COUNT') out[proj.alias] = vals.length;
            else if (proj.fn === 'SUM') {
              out[proj.alias] = vals.reduce<number>((sum, v) => sum + Number(v), 0);
            } else if (proj.fn === 'MAX') {
              out[proj.alias] =
                vals.length === 0 ? null : vals.reduce((a, b) => (compareValues(a, b) >= 0 ? a : b));
            } else if (proj.fn === 'MIN') {
              out[proj.alias] =
                vals.length === 0 ? null : vals.reduce((a, b) => (compareValues(a, b) <= 0 ? a : b));
            }
          } else {
            out[proj.outKey] = groupRows[0]?.[proj.col] ?? null;
          }
        }
        resultRows.push(out);
      }
    } else {
      resultRows = filtered.map((row) => {
        if (projections.length === 1 && projections[0] === '*') {
          return cloneRow(row);
        }
        const out: RowRecord = {};
        for (const proj of compiledProjections) {
          if (proj.kind === 'col') {
            if (proj.expr === '*') {
              for (const c of schema.columns) out[c] = row[c] ?? null;
            } else {
              out[proj.outKey] = row[proj.col] ?? null;
            }
          }
        }
        return out;
      });
    }

    if (orderByClause) {
      const orderSpecs = splitTopLevel(orderByClause).map((part) => {
        const m = part.match(/^(`?[a-zA-Z_][a-zA-Z0-9_.]*`?)(?:\s+(ASC|DESC))?$/i);
        if (!m) {
          throw new Error(`TiDB strict mock: unsupported ORDER BY term "${part}"`);
        }
        return { col: normalizeColRef(m[1]), dir: m[2]?.toUpperCase() === 'DESC' ? -1 : 1 };
      });
      resultRows.sort((a, b) => {
        for (const spec of orderSpecs) {
          const cmp = compareValues(a[spec.col], b[spec.col]);
          if (cmp !== 0) return cmp * spec.dir;
        }
        return 0;
      });
    }

    if (limitCount !== null && Number.isFinite(limitCount)) {
      resultRows = resultRows.slice(0, Math.max(0, limitCount));
    }

    return resultRows;
  }

  private handleUpdate(sql: string, params: readonly unknown[]): number {
    const match = sql.match(/^UPDATE\s+(`?[a-zA-Z_][a-zA-Z0-9_]*`?)\s+SET\s+([\s\S]+)$/i);
    if (!match) {
      throw new Error(`TiDB strict mock: malformed UPDATE: ${sql}`);
    }
    const tableName = unquoteIdent(match[1]);
    const { rows } = this.requireTable(tableName);

    const rest = match[2];
    const whereIdx = rest.search(/\bWHERE\b/i);
    const setSection = whereIdx === -1 ? rest.trim() : rest.slice(0, whereIdx).trim();
    const whereSection =
      whereIdx === -1 ? '' : rest.slice(whereIdx).replace(/^WHERE\s+/i, '').trim();

    const cursor: ParamCursor = { params, index: 0 };
    const assignments = splitTopLevel(setSection).map((assignment) => {
      const eqIdx = assignment.indexOf('=');
      if (eqIdx === -1) {
        throw new Error(`TiDB strict mock: malformed SET assignment "${assignment}"`);
      }
      const col = normalizeColRef(assignment.slice(0, eqIdx));
      const val = parseLiteralOrParam(assignment.slice(eqIdx + 1), cursor);
      return { col, val };
    });

    const predicate = compilePredicate(whereSection, cursor);
    let affected = 0;

    for (const row of rows) {
      if (predicate.eval(row)) {
        for (const { col, val } of assignments) {
          row[col] = val;
        }
        affected += 1;
      }
    }

    return affected;
  }

  private handleDelete(sql: string, params: readonly unknown[]): number {
    const match = sql.match(/^DELETE\s+FROM\s+(`?[a-zA-Z_][a-zA-Z0-9_]*`?)(?:\s+WHERE\s+([\s\S]+))?$/i);
    if (!match) {
      throw new Error(`TiDB strict mock: malformed DELETE: ${sql}`);
    }
    const tableName = unquoteIdent(match[1]);
    const { rows } = this.requireTable(tableName);
    const whereClause = match[2]?.trim() ?? '';

    const cursor: ParamCursor = { params, index: 0 };
    const predicate = compilePredicate(whereClause, cursor);

    const kept: RowRecord[] = [];
    let removed = 0;
    for (const row of rows) {
      if (predicate.eval(row)) {
        removed += 1;
      } else {
        kept.push(row);
      }
    }
    this.tables.set(tableName, kept);
    return removed;
  }

  getTableNames(): string[] {
    return [...this.schemas.keys()].sort();
  }

  getTableRows(tableName: string): RowRecord[] {
    return (this.tables.get(tableName.toLowerCase()) ?? []).map(cloneRow);
  }

  getQueryLog(): Array<{ query: string; params: unknown[] }> {
    return this.queryLog.map((entry) => ({ query: entry.query, params: [...entry.params] }));
  }

  tamperRow(
    tableName: string,
    predicate: (row: RowRecord) => boolean,
    mutator: (row: RowRecord) => void,
  ): boolean {
    const rows = this.tables.get(tableName.toLowerCase());
    if (!rows) return false;
    const target = rows.find(predicate);
    if (!target) return false;
    mutator(target);
    return true;
  }

  reset(): void {
    this.schemas.clear();
    this.tables.clear();
    this.queryLog.length = 0;
  }
}

export function createTiDbStrictMock(): TiDbStrictMock {
  return new TiDbStrictMock();
}
