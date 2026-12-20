#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const FORGE_DIR = path.join(REPO_ROOT, 'apps', 'forge-app');
const MANIFEST_PATH = path.join(FORGE_DIR, 'manifest.yml');
const SCHEMA_PATH = path.join(FORGE_DIR, 'src', 'db', 'schema.sql');
const FORGE_SRC_DIR = path.join(FORGE_DIR, 'src');
const SEED_PATH = path.join(FORGE_DIR, 'src', 'seed.json');
const RULESETS_DIR = path.join(REPO_ROOT, 'packages', 'domain-rules', 'rulesets');

const REQUIRED_GRAPH_SCOPES = [
  'read:graph:user:atlassian',
  'read:graph:team:atlassian',
  'read:graph:issue:jira',
  'read:graph:page:confluence',
];

const CUSTOM_UI_MODULES = [
  'jira:issuePanel',
  'jira:projectPage',
  'confluence:contentBylineItem',
];

const EXECUTABLE_EXTENSIONS = new Set([
  '.sh', '.bash', '.zsh', '.py', '.js', '.mjs', '.cjs', '.ts', '.mts', '.cts',
  '.rb', '.pl', '.php', '.ps1', '.bat', '.cmd', '.exe', '.bin', '.wasm',
]);

const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.yml', '.yaml',
  '.md', '.sql', '.css', '.html', '.svg', '.txt', '.sh',
]);

const HYGIENE_EXCLUDED_DIRS = new Set(['node_modules', '.git', 'dist', 'static']);
const HYGIENE_EXCLUDED_FILES = new Set([
  'package-lock.json',
  path.normalize('apps/forge-app/src/seed.json'),
  path.normalize('scripts/verify_invariants.mjs'),
]);

const MARKER_PATTERN = new RegExp(
  '\\b(?:' + ['TO' + 'DO', 'FIX' + 'ME', 'T' + 'BD', 'PLACE' + 'HOLDER'].join('|') + ')\\b'
);

const SECRET_PATTERNS = [
  { label: 'sk- token', pattern: /\bsk-[A-Za-z0-9_-]{12,}\b/ },
  { label: 'AWS AKIA key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: 'GitHub ghp_ token', pattern: /\bghp_[A-Za-z0-9]{16,}\b/ },
];

let passCount = 0;
let failCount = 0;

function pass(label, detail) {
  passCount += 1;
  console.log(`[PASS] ${label}${detail ? `: ${detail}` : ''}`);
}

function fail(label, detail) {
  failCount += 1;
  console.log(`[FAIL] ${label}${detail ? `: ${detail}` : ''}`);
}

function check(condition, label, detail) {
  if (condition) {
    pass(label, detail);
  } else {
    fail(label, detail);
  }
}

function parseArgs(argv) {
  let edition = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--edition') {
      edition = argv[i + 1] ?? null;
      i += 1;
    } else if (arg.startsWith('--edition=')) {
      edition = arg.slice('--edition='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (edition !== null && edition !== 'judge' && edition !== 'marketplace') {
    throw new Error(`Invalid --edition value: ${String(edition)} (expected "judge" or "marketplace")`);
  }
  return { edition };
}

function walkFiles(dir, { excludeDirs = new Set() } = {}) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (excludeDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, { excludeDirs }));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function canonicalizeJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalizeJson).join(',') + ']';
  }
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(value[k])}`).join(',') + '}';
}

function computeEntryHash(prevEntryHash, entry) {
  const payloadObj = {
    actorAccountId: entry.actorAccountId,
    capaId: entry.capaId,
    eventType: entry.eventType,
    payload: entry.payload,
    recordedAtUtc: entry.recordedAtUtc,
    seq: entry.seq,
  };
  const preimage = `${prevEntryHash}|${canonicalizeJson(payloadObj)}`;
  return crypto.createHash('sha256').update(preimage, 'utf8').digest('hex');
}

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return null;
  const parsed = yaml.load(match[1]);
  return parsed && typeof parsed === 'object' ? parsed : null;
}

function countLines(content) {
  const normalized = content.replace(/\r?\n$/, '');
  if (normalized.length === 0) return 0;
  return normalized.split(/\r?\n/).length;
}

function buildResourcesMap(manifest) {
  const map = new Map();
  const list = Array.isArray(manifest.resources) ? manifest.resources : [];
  for (const res of list) {
    if (res && typeof res.key === 'string') {
      map.set(res.key, res);
    }
  }
  return map;
}

function resolveResourceRef(ref, resourcesMap) {
  if (typeof ref !== 'string') return null;
  if (ref.startsWith('resource:')) {
    const rest = ref.slice('resource:'.length);
    const semiIdx = rest.indexOf(';');
    const key = semiIdx === -1 ? rest : rest.slice(0, semiIdx);
    const subPath = semiIdx === -1 ? '' : rest.slice(semiIdx + 1);
    const res = resourcesMap.get(key);
    if (!res || typeof res.path !== 'string') {
      return { key, subPath, resolved: null, error: `Unknown resource key "${key}"` };
    }
    const base = path.join(FORGE_DIR, res.path);
    const resolved = subPath ? path.join(base, subPath) : base;
    return { key, subPath, resolved, error: null };
  }
  return null;
}

function resolveSkillDir(skill, resourcesMap) {
  if (!skill || typeof skill !== 'object') return null;
  const candidates = [skill.path, skill.folder, skill.directory, skill.resource];
  for (const cand of candidates) {
    if (typeof cand !== 'string' || cand.length === 0) continue;
    if (cand.startsWith('resource:')) {
      const ref = resolveResourceRef(cand, resourcesMap);
      if (ref?.resolved) return ref.resolved;
    } else if (resourcesMap.has(cand) && typeof resourcesMap.get(cand).path === 'string') {
      return path.join(FORGE_DIR, resourcesMap.get(cand).path);
    } else {
      return path.join(FORGE_DIR, cand);
    }
  }
  if (typeof skill.key === 'string') {
    const direct = path.join(FORGE_DIR, 'skills', skill.key);
    if (fs.existsSync(direct)) return direct;
  }
  return null;
}

function collectStrings(node, out = []) {
  if (typeof node === 'string') {
    out.push(node);
  } else if (Array.isArray(node)) {
    for (const item of node) collectStrings(item, out);
  } else if (node && typeof node === 'object') {
    for (const val of Object.values(node)) collectStrings(val, out);
  }
  return out;
}

function collectFunctionRefs(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) collectFunctionRefs(item, out);
    return out;
  }
  for (const [k, v] of Object.entries(node)) {
    if (k === 'function' && typeof v === 'string') {
      out.push(v);
    } else if (v && typeof v === 'object') {
      collectFunctionRefs(v, out);
    }
  }
  return out;
}

function extractToolKeys(raw) {
  const keys = [];
  if (typeof raw === 'string') {
    return raw.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') {
        keys.push(item.trim());
      } else if (item && typeof item === 'object') {
        const k = item.key ?? item.tool ?? item.action ?? item.name;
        if (typeof k === 'string') keys.push(k.trim());
      }
    }
    return keys.filter(Boolean);
  }
  if (raw && typeof raw === 'object') {
    return Object.keys(raw);
  }
  return keys;
}

function setsEqual(a, b) {
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
}

function diffSets(a, b) {
  const onlyA = [...a].filter((x) => !b.has(x)).sort();
  const onlyB = [...b].filter((x) => !a.has(x)).sort();
  const parts = [];
  if (onlyA.length) parts.push(`extra: [${onlyA.join(', ')}]`);
  if (onlyB.length) parts.push(`missing: [${onlyB.join(', ')}]`);
  return parts.join('; ');
}

function hasStaticHtmlResource(resEntry) {
  if (!resEntry || typeof resEntry.path !== 'string') return false;
  const full = path.join(FORGE_DIR, resEntry.path);
  if (!fs.existsSync(full)) return false;
  const stat = fs.statSync(full);
  if (stat.isFile()) return full.endsWith('.html');
  const norm = resEntry.path.replace(/\\/g, '/');
  if (norm.startsWith('static/')) return true;
  return fs.readdirSync(full).some((name) => name.endsWith('.html'));
}

function stripSqlComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--[^\r\n]*/g, '');
}

function hasBalancedParens(stmt) {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < stmt.length; i++) {
    const ch = stmt[i];
    const prev = stmt[i - 1];
    if (ch === "'" && !inDouble && prev !== '\\') inSingle = !inSingle;
    else if (ch === '"' && !inSingle && prev !== '\\') inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0 && !inSingle && !inDouble;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[FAIL] CLI args: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  console.log('=== CapaLattice Forge Invariant Gatekeeper ===');

  let manifestRaw = '';
  let manifest = null;
  if (!fs.existsSync(MANIFEST_PATH)) {
    fail('Manifest presence', `Missing ${MANIFEST_PATH}`);
  } else {
    manifestRaw = fs.readFileSync(MANIFEST_PATH, 'utf8');
    try {
      manifest = yaml.load(manifestRaw);
      check(Boolean(manifest && typeof manifest === 'object'), 'Manifest YAML parse', 'apps/forge-app/manifest.yml');
    } catch (err) {
      fail('Manifest YAML parse', err instanceof Error ? err.message : String(err));
    }
  }

  const resourcesMap = manifest ? buildResourcesMap(manifest) : new Map();

  // Invariant 1: Jan 5, 2027 app.rovo & Skill Limits
  const rovo = manifest?.app?.rovo;
  if (!rovo || typeof rovo !== 'object') {
    fail('Invariant 1 (app.rovo)', 'app.rovo section missing');
  } else {
    check(
      typeof rovo.tag === 'string' && rovo.tag.trim().length > 0 && rovo.tag.length <= 8,
      'Invariant 1 (app.rovo.tag)',
      `length=${typeof rovo.tag === 'string' ? rovo.tag.length : 'invalid'} (max 8)`
    );
    check(
      typeof rovo.description === 'string' && rovo.description.trim().length > 0 && rovo.description.length <= 100,
      'Invariant 1 (app.rovo.description)',
      `length=${typeof rovo.description === 'string' ? rovo.description.length : 'invalid'} (max 100)`
    );
    const keywords = rovo.keywords;
    const kwValid = Array.isArray(keywords) && keywords.every((k) => typeof k === 'string' && k.trim().length > 0);
    const kwTotalLen = kwValid ? keywords.reduce((sum, k) => sum + k.length, 0) : Infinity;
    check(
      kwValid && kwTotalLen <= 50,
      'Invariant 1 (app.rovo.keywords)',
      kwValid ? `count=${keywords.length}, combinedChars=${kwTotalLen} (max 50)` : 'must be non-empty string array'
    );
  }

  const skillModules = Array.isArray(manifest?.modules?.['rovo:skill']) ? manifest.modules['rovo:skill'] : [];
  let firstSkillFrontmatter = null;
  if (skillModules.length === 0) {
    fail('Invariant 1 (rovo:skill modules)', 'No modules["rovo:skill"] entries declared');
  } else {
    for (const skill of skillModules) {
      const label = skill?.key ?? 'unknown';
      const skillDir = resolveSkillDir(skill, resourcesMap);
      if (!skillDir || !fs.existsSync(skillDir) || !fs.statSync(skillDir).isDirectory()) {
        fail(`Invariant 1 (rovo:skill ${label})`, `Skill directory not found: ${String(skillDir)}`);
        continue;
      }
      const folderName = path.basename(skillDir);
      const skillMdPath = path.join(skillDir, 'SKILL.md');
      if (!fs.existsSync(skillMdPath)) {
        fail(`Invariant 1 (rovo:skill ${label})`, `Missing SKILL.md in ${folderName}`);
        continue;
      }
      const skillMd = fs.readFileSync(skillMdPath, 'utf8');
      const fm = parseFrontmatter(skillMd);
      if (!firstSkillFrontmatter) firstSkillFrontmatter = fm;
      const fmName = fm?.name;
      const lineCount = countLines(skillMd);
      check(
        typeof fmName === 'string' && fmName.length > 0 && fmName.length <= 55 && fmName === folderName,
        `Invariant 1 (SKILL.md name: ${label})`,
        `name="${String(fmName)}", folder="${folderName}", length=${typeof fmName === 'string' ? fmName.length : 'invalid'} (max 55)`
      );
      check(
        lineCount <= 500,
        `Invariant 1 (SKILL.md length: ${label})`,
        `${lineCount} lines (max 500)`
      );

      const skillFiles = walkFiles(skillDir);
      const badScripts = [];
      for (const file of skillFiles) {
        const ext = path.extname(file).toLowerCase();
        const mode = fs.statSync(file).mode;
        if (EXECUTABLE_EXTENSIONS.has(ext) || (mode & 0o111) !== 0) {
          badScripts.push(path.relative(REPO_ROOT, file));
        }
      }
      check(
        badScripts.length === 0,
        `Invariant 1 (no executable scripts: ${label})`,
        badScripts.length === 0 ? 'clean' : badScripts.join(', ')
      );
    }
  }

  // Invariant 2: Pure Native Forge ("Runs on Atlassian")
  const runtime = manifest?.app?.runtime;
  check(
    runtime?.name === 'nodejs26.x' && runtime?.architecture === 'arm64',
    'Invariant 2 (app.runtime)',
    `name=${String(runtime?.name)}, architecture=${String(runtime?.architecture)}`
  );

  if (manifestRaw) {
    const manifestBytes = Buffer.byteLength(manifestRaw, 'utf8');
    check(
      manifestBytes < 204800,
      'Invariant 2 (manifest.yml size)',
      `${manifestBytes} bytes (< 204800)`
    );
  }

  const extPerms = manifest?.permissions?.external;
  let extEntryCount = 0;
  if (Array.isArray(extPerms)) {
    extEntryCount = extPerms.length;
  } else if (extPerms && typeof extPerms === 'object') {
    for (const val of Object.values(extPerms)) {
      if (Array.isArray(val)) extEntryCount += val.length;
      else if (val && typeof val === 'object') extEntryCount += Object.keys(val).length;
      else if (val) extEntryCount += 1;
    }
  }
  check(
    extEntryCount === 0,
    'Invariant 2 (zero permissions.external)',
    `entries=${extEntryCount}`
  );

  const repoFilesNoModules = walkFiles(REPO_ROOT, { excludeDirs: new Set(['node_modules', '.git']) });
  const forbiddenNativeFiles = repoFilesNoModules
    .filter((f) => {
      const ext = path.extname(f).toLowerCase();
      return ext === '.wasm' || ext === '.rs';
    })
    .map((f) => path.relative(REPO_ROOT, f));
  check(
    forbiddenNativeFiles.length === 0,
    'Invariant 2 (zero .wasm/.rs files)',
    forbiddenNativeFiles.length === 0 ? 'clean' : forbiddenNativeFiles.join(', ')
  );

  const resources = Array.isArray(manifest?.resources) ? manifest.resources : [];
  const longResourceKeys = resources
    .filter((r) => typeof r?.key !== 'string' || r.key.length > 23)
    .map((r) => `${String(r?.key)} (len=${typeof r?.key === 'string' ? r.key.length : 'invalid'})`);
  check(
    longResourceKeys.length === 0,
    'Invariant 2 (resources[].key <= 23 chars)',
    longResourceKeys.length === 0 ? `${resources.length} keys valid` : longResourceKeys.join(', ')
  );

  const missingResources = [];
  for (const res of resources) {
    if (typeof res?.path !== 'string') {
      missingResources.push(`${String(res?.key)}: missing path`);
      continue;
    }
    const target = path.join(FORGE_DIR, res.path);
    if (!fs.existsSync(target)) {
      missingResources.push(`${res.key} -> ${res.path}`);
    }
  }
  check(
    missingResources.length === 0,
    'Invariant 2 (declared resource paths exist)',
    missingResources.length === 0 ? `${resources.length} paths exist` : missingResources.join(', ')
  );

  const resourceRefs = collectStrings(manifest).filter((s) => s.startsWith('resource:'));
  const brokenRefs = [];
  for (const ref of resourceRefs) {
    const info = resolveResourceRef(ref, resourcesMap);
    if (!info || info.error) {
      brokenRefs.push(`${ref} (${info?.error ?? 'unresolved'})`);
    } else if (!fs.existsSync(info.resolved)) {
      brokenRefs.push(`${ref} (missing ${path.relative(REPO_ROOT, info.resolved)})`);
    }
  }
  check(
    brokenRefs.length === 0,
    'Invariant 2 (resource:<key>;<file> refs exist)',
    brokenRefs.length === 0 ? `${resourceRefs.length} refs valid` : brokenRefs.join(', ')
  );

  // Invariant 3: Forge SQL (TiDB) Strictness
  const sqlModules = manifest?.modules?.sql;
  const sqlList = Array.isArray(sqlModules) ? sqlModules : sqlModules ? [sqlModules] : [];
  const hasMysqlEngine = sqlList.length > 0 && sqlList.every((s) => s?.engine === 'mysql');
  check(
    hasMysqlEngine,
    'Invariant 3 (modules.sql engine: mysql)',
    sqlList.length > 0 ? `engines=[${sqlList.map((s) => String(s?.engine)).join(', ')}]` : 'modules.sql missing'
  );

  const sqlScanFiles = [];
  if (fs.existsSync(SCHEMA_PATH)) {
    sqlScanFiles.push(SCHEMA_PATH);
  } else {
    fail('Invariant 3 (schema.sql presence)', `Missing ${path.relative(REPO_ROOT, SCHEMA_PATH)}`);
  }
  for (const file of walkFiles(FORGE_SRC_DIR)) {
    if (!file.endsWith('.ts')) continue;
    const rel = path.relative(FORGE_DIR, file).replace(/\\/g, '/');
    if (rel.includes('/tests/') || rel.startsWith('tests/') || rel.includes('__tests__/') || /\.(?:test|spec)\.ts$/.test(rel)) {
      continue;
    }
    sqlScanFiles.push(file);
  }

  const sqlViolations = [];
  for (const file of sqlScanFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(REPO_ROOT, file);
    if (/\bFOREIGN\s+KEY\b/i.test(content)) {
      sqlViolations.push(`${rel}: forbidden FOREIGN KEY`);
    }
    if (/\bAUTO_INCREMENT\b/i.test(content)) {
      sqlViolations.push(`${rel}: forbidden AUTO_INCREMENT`);
    }
  }
  check(
    sqlViolations.length === 0,
    'Invariant 3 (no FOREIGN KEY / AUTO_INCREMENT)',
    sqlViolations.length === 0 ? `${sqlScanFiles.length} files clean` : sqlViolations.join('; ')
  );

  if (fs.existsSync(SCHEMA_PATH)) {
    const schemaStripped = stripSqlComments(fs.readFileSync(SCHEMA_PATH, 'utf8'));
    const statements = schemaStripped
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    const badStatements = [];
    for (let i = 0; i < statements.length; i++) {
      const stmt = statements[i];
      const isCreateTable = /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"]?[a-zA-Z_][a-zA-Z0-9_]*[`"]?\s*\(/i.test(stmt);
      if (!isCreateTable || !hasBalancedParens(stmt)) {
        badStatements.push(`stmt#${i + 1}`);
      }
    }
    check(
      statements.length > 0 && badStatements.length === 0,
      'Invariant 3 (schema.sql single CREATE TABLE statements)',
      badStatements.length === 0 ? `${statements.length} valid CREATE TABLE statements` : `invalid: ${badStatements.join(', ')}`
    );
  }

  // Invariant 4: rovo:mcp & 1:1 SKILL.md Tool Sync
  const mcpModules = Array.isArray(manifest?.modules?.['rovo:mcp']) ? manifest.modules['rovo:mcp'] : [];
  check(
    mcpModules.length === 1,
    'Invariant 4 (at most 1 rovo:mcp module)',
    `count=${mcpModules.length}`
  );
  if (mcpModules.length >= 1) {
    const mcp = mcpModules[0];
    check(
      typeof mcp?.name === 'string' && mcp.name.trim().length > 0 && mcp.name.length <= 30,
      'Invariant 4 (rovo:mcp name <= 30 chars)',
      `name="${String(mcp?.name)}", length=${typeof mcp?.name === 'string' ? mcp.name.length : 'invalid'}`
    );

    const mcpTools = new Set(extractToolKeys(mcp?.tools));
    const skillDepTools = new Set(extractToolKeys(skillModules[0]?.dependencies?.tools));
    const frontmatterTools = new Set(extractToolKeys(firstSkillFrontmatter?.['allowed-tools']));
    const actionModules = Array.isArray(manifest?.modules?.action) ? manifest.modules.action : [];
    const actionKeys = new Set(extractToolKeys(actionModules));

    const allNonEmpty = mcpTools.size > 0;
    const depMatch = setsEqual(mcpTools, skillDepTools);
    const fmMatch = setsEqual(mcpTools, frontmatterTools);
    const actionMatch = setsEqual(mcpTools, actionKeys);

    check(
      allNonEmpty && depMatch,
      'Invariant 4 (rovo:mcp.tools == rovo:skill.dependencies.tools)',
      depMatch ? `${mcpTools.size} tools synced` : diffSets(mcpTools, skillDepTools)
    );
    check(
      allNonEmpty && fmMatch,
      'Invariant 4 (rovo:mcp.tools == SKILL.md allowed-tools)',
      fmMatch ? `${mcpTools.size} tools synced` : diffSets(mcpTools, frontmatterTools)
    );
    check(
      allNonEmpty && actionMatch,
      'Invariant 4 (rovo:mcp.tools == modules.action keys)',
      actionMatch ? `${mcpTools.size} tools synced` : diffSets(mcpTools, actionKeys)
    );
  }

  const agentModules = Array.isArray(manifest?.modules?.['rovo:agent']) ? manifest.modules['rovo:agent'] : [];
  if (agentModules.length === 0) {
    fail('Invariant 4 (rovo:agent modules)', 'No modules["rovo:agent"] entries declared');
  } else {
    const badAgents = agentModules
      .filter((a) => typeof a?.name !== 'string' || a.name.trim().length === 0 || a.name.length > 30)
      .map((a) => `${String(a?.key ?? 'unknown')}: "${String(a?.name)}" (len=${typeof a?.name === 'string' ? a.name.length : 'invalid'})`);
    check(
      badAgents.length === 0,
      'Invariant 4 (rovo:agent.name <= 30 chars)',
      badAgents.length === 0 ? `${agentModules.length} agents valid` : badAgents.join(', ')
    );
  }

  // Invariant 5: jira:workflowValidator Lambda + Custom UI Rule
  const validators = Array.isArray(manifest?.modules?.['jira:workflowValidator']) ? manifest.modules['jira:workflowValidator'] : [];
  if (validators.length === 0) {
    fail('Invariant 5 (jira:workflowValidator)', 'No jira:workflowValidator module declared');
  } else {
    for (const v of validators) {
      const label = v?.key ?? 'unknown';
      const hasFn = typeof v?.function === 'string' && v.function.length > 0;
      const hasExpr = v?.expression !== undefined;
      check(
        hasFn && !hasExpr,
        `Invariant 5 (validator ${label} uses function, not expression)`,
        `function=${String(v?.function)}, hasExpression=${String(hasExpr)}`
      );

      for (const surfaceName of ['create', 'edit', 'view']) {
        const surface = v?.[surfaceName];
        const resKey = surface?.resource;
        const resExists = typeof resKey === 'string' && resourcesMap.has(resKey);
        const notNative = surface?.render !== 'native';
        check(
          Boolean(surface && resExists && notNative),
          `Invariant 5 (validator ${label}.${surfaceName} Custom UI)`,
          `resource=${String(resKey)}, render=${String(surface?.render)}`
        );
      }
    }
  }

  const badCustomUiModules = [];
  for (const modType of CUSTOM_UI_MODULES) {
    const entries = Array.isArray(manifest?.modules?.[modType]) ? manifest.modules[modType] : [];
    for (const entry of entries) {
      const resEntry = typeof entry?.resource === 'string' ? resourcesMap.get(entry.resource) : null;
      if (resEntry && hasStaticHtmlResource(resEntry) && entry.render === 'native') {
        badCustomUiModules.push(`${modType}:${String(entry?.key)}`);
      }
    }
  }
  check(
    badCustomUiModules.length === 0,
    'Invariant 5 (no render:native on static HTML Custom UI modules)',
    badCustomUiModules.length === 0 ? 'clean' : badCustomUiModules.join(', ')
  );

  // Invariant 6: Teamwork Graph API Rule
  const srcFiles = walkFiles(FORGE_SRC_DIR);
  const cypherHits = [];
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    if (content.includes('cypherQuery')) {
      cypherHits.push(path.relative(REPO_ROOT, file));
    }
  }
  check(
    cypherHits.length === 0,
    'Invariant 6 (zero literal cypherQuery in forge-app/src)',
    cypherHits.length === 0 ? `${srcFiles.length} files clean` : cypherHits.join(', ')
  );

  const declaredScopes = new Set(
    Array.isArray(manifest?.permissions?.scopes) ? manifest.permissions.scopes : []
  );
  const missingScopes = REQUIRED_GRAPH_SCOPES.filter((s) => !declaredScopes.has(s));
  check(
    missingScopes.length === 0,
    'Invariant 6 (Teamwork Graph scopes declared)',
    missingScopes.length === 0 ? `${REQUIRED_GRAPH_SCOPES.length}/4 present` : `missing: ${missingScopes.join(', ')}`
  );

  // Invariant 7: Dual-Edition Licensing Check
  const licensingEnabled = manifest?.app?.licensing?.enabled;
  const licensingIsBool = typeof licensingEnabled === 'boolean';
  let editionMatch = licensingIsBool;
  let editionDetail = `enabled=${String(licensingEnabled)}`;
  if (args.edition === 'judge') {
    editionMatch = licensingEnabled === false;
    editionDetail += ' (expected false for judge)';
  } else if (args.edition === 'marketplace') {
    editionMatch = licensingEnabled === true;
    editionDetail += ' (expected true for marketplace)';
  }
  check(editionMatch, 'Invariant 7 (dual-edition licensing)', editionDetail);

  // Invariant 8: 11/11 Seed Hash Parity + Hygiene Gate
  if (!fs.existsSync(SEED_PATH)) {
    fail('Invariant 8 (seed.json presence)', `Missing ${path.relative(REPO_ROOT, SEED_PATH)}`);
  } else {
    const seed = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
    const genesisHash = seed.genesisHash;
    let totalEntries = 0;
    let validEntries = 0;
    const mismatches = [];

    for (const scenario of Array.isArray(seed.scenarios) ? seed.scenarios : []) {
      const ledger = Array.isArray(scenario.auditLedger) ? scenario.auditLedger : [];
      let expectedPrev = genesisHash;
      for (let i = 0; i < ledger.length; i++) {
        const entry = ledger[i];
        totalEntries += 1;
        const seqOk = entry.seq === i + 1;
        const prevOk = entry.prevEntryHash === expectedPrev;
        const computed = computeEntryHash(entry.prevEntryHash, entry);
        const hashOk = computed === entry.entryHash;
        if (seqOk && prevOk && hashOk) {
          validEntries += 1;
        } else {
          mismatches.push(`${scenario.scenarioId}#${entry.seq} (seqOk=${seqOk}, prevOk=${prevOk}, hashOk=${hashOk})`);
        }
        expectedPrev = entry.entryHash;
      }
    }
    check(
      totalEntries === 11 && validEntries === 11,
      'Invariant 8 (seed.json hash-chain parity)',
      `${validEntries}/${totalEntries} valid${mismatches.length ? `: ${mismatches.join('; ')}` : ''}`
    );
  }

  const hygieneFiles = walkFiles(REPO_ROOT, { excludeDirs: HYGIENE_EXCLUDED_DIRS });
  const hygieneIssues = [];
  for (const file of hygieneFiles) {
    const rel = path.normalize(path.relative(REPO_ROOT, file));
    if (HYGIENE_EXCLUDED_FILES.has(rel)) continue;
    const ext = path.extname(file).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext) && path.basename(file) !== 'Dockerfile') continue;
    const content = fs.readFileSync(file, 'utf8');
    const markerMatch = content.match(MARKER_PATTERN);
    if (markerMatch) {
      hygieneIssues.push(`${rel}: forbidden marker "${markerMatch[0]}"`);
    }
    for (const sp of SECRET_PATTERNS) {
      if (sp.pattern.test(content)) {
        hygieneIssues.push(`${rel}: possible ${sp.label}`);
      }
    }
  }
  check(
    hygieneIssues.length === 0,
    'Invariant 8 (hygiene & secret-scan gate)',
    hygieneIssues.length === 0 ? 'clean' : hygieneIssues.join('; ')
  );

  // Additional Check A: Manifest function references resolve in modules.function
  const declaredFunctions = new Set(
    (Array.isArray(manifest?.modules?.function) ? manifest.modules.function : [])
      .map((f) => f?.key)
      .filter((k) => typeof k === 'string')
  );
  const nonFunctionModules = { ...(manifest?.modules ?? {}) };
  delete nonFunctionModules.function;
  const referencedFunctions = [...new Set(collectFunctionRefs(nonFunctionModules))];
  const danglingFunctions = referencedFunctions.filter((fn) => !declaredFunctions.has(fn));
  check(
    danglingFunctions.length === 0,
    'Manifest Check (module function refs exist)',
    danglingFunctions.length === 0
      ? `${referencedFunctions.length} refs resolved against ${declaredFunctions.size} functions`
      : `dangling: ${danglingFunctions.join(', ')}`
  );

  // Additional Check B: packages/domain-rules/rulesets/*.json (4 valid JSON files)
  if (!fs.existsSync(RULESETS_DIR)) {
    fail('Rulesets Check (directory exists)', `Missing ${path.relative(REPO_ROOT, RULESETS_DIR)}`);
  } else {
    const jsonFiles = fs.readdirSync(RULESETS_DIR).filter((f) => f.endsWith('.json')).sort();
    const invalidJson = [];
    for (const f of jsonFiles) {
      try {
        JSON.parse(fs.readFileSync(path.join(RULESETS_DIR, f), 'utf8'));
      } catch (err) {
        invalidJson.push(`${f}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    check(
      jsonFiles.length === 4 && invalidJson.length === 0,
      'Rulesets Check (4 valid JSON files)',
      invalidJson.length === 0 ? `${jsonFiles.length}/4 valid (${jsonFiles.join(', ')})` : invalidJson.join('; ')
    );
  }

  console.log(`\nSummary: ${passCount} passed, ${failCount} failed`);
  process.exit(failCount > 0 ? 1 : 0);
}

main();
