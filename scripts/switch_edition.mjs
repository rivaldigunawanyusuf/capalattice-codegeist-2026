#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const MANIFEST_PATH = path.join(REPO_ROOT, 'apps', 'forge-app', 'manifest.yml');
const ENV_DEPLOY_PATH = path.join(REPO_ROOT, '.env.deploy.local');

function usage() {
  console.error(
    'Usage: node scripts/switch_edition.mjs <judge|marketplace|--check> [--app-id=<ari-or-uuid>]\n' +
      '       node scripts/switch_edition.mjs --edition=<judge|marketplace> [--app-id=<ari-or-uuid>]'
  );
}

function loadManifest(raw) {
  const doc = yaml.load(raw);
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error('manifest.yml root must be a YAML mapping');
  }
  return doc;
}

function loadEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function normalizeAppId(value) {
  const cleaned = String(value ?? '').trim();
  if (!cleaned) return null;
  if (cleaned.startsWith('ari:cloud:ecosystem::app/')) return cleaned;
  if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(cleaned)) {
    return `ari:cloud:ecosystem::app/${cleaned.toLowerCase()}`;
  }
  return null;
}

function isUsableAppId(ari) {
  if (!ari) return false;
  const uuid = ari.replace('ari:cloud:ecosystem::app/', '');
  return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(uuid);
}

function replaceAppId(raw, targetAri) {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  let inApp = false;
  let appIndent = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = line.search(/\S/);

    if (inApp && indent <= appIndent) {
      inApp = false;
    }
    if (!inApp && indent === 0 && /^app\s*:/.test(trimmed)) {
      inApp = true;
      appIndent = indent;
      continue;
    }
    if (inApp && indent > appIndent && /^id\s*:/.test(trimmed)) {
      const match = line.match(/^(\s*id\s*:\s*)(.+)$/);
      if (!match) return null;
      lines[i] = `${match[1]}${targetAri}`;
      return lines.join(eol);
    }
  }
  return null;
}

function replaceLicensingEnabled(raw, targetValue) {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  let inApp = false;
  let appIndent = -1;
  let inLicensing = false;
  let licensingIndent = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = line.search(/\S/);

    if (inApp && indent <= appIndent) {
      inApp = false;
      inLicensing = false;
    }
    if (inLicensing && indent <= licensingIndent) {
      inLicensing = false;
    }

    if (!inApp && indent === 0 && /^app\s*:/.test(trimmed)) {
      inApp = true;
      appIndent = indent;
      continue;
    }
    if (inApp && !inLicensing && indent > appIndent && /^licensing\s*:/.test(trimmed)) {
      inLicensing = true;
      licensingIndent = indent;
      continue;
    }
    if (inLicensing && indent > licensingIndent && /^enabled\s*:/.test(trimmed)) {
      const match = line.match(/^(\s*enabled\s*:\s*)(?:true|false)(.*)$/);
      if (!match) {
        return null;
      }
      lines[i] = `${match[1]}${String(targetValue)}${match[2]}`;
      return lines.join(eol);
    }
  }

  return null;
}

function parseArgs(argv) {
  let mode = null;
  let explicitAppId = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') {
      if (mode) throw new Error(`Conflicting arguments: ${mode} and ${arg}`);
      mode = '--check';
    } else if (arg === 'judge' || arg === 'marketplace') {
      if (mode) throw new Error(`Conflicting arguments: ${mode} and ${arg}`);
      mode = arg;
    } else if (arg.startsWith('--edition=')) {
      const val = arg.slice('--edition='.length).trim();
      if (val !== 'judge' && val !== 'marketplace') {
        throw new Error(`Invalid edition value: ${val}`);
      }
      if (mode) throw new Error(`Conflicting arguments: ${mode} and ${arg}`);
      mode = val;
    } else if (arg === '--edition') {
      const next = argv[i + 1];
      if (!next || (next !== 'judge' && next !== 'marketplace')) {
        throw new Error(`Invalid or missing value for --edition: ${next ?? '(missing)'}`);
      }
      if (mode) throw new Error(`Conflicting arguments: ${mode} and --edition ${next}`);
      mode = next;
      i += 1;
    } else if (arg.startsWith('--app-id=')) {
      explicitAppId = arg.slice('--app-id='.length).trim();
    } else if (arg === '--app-id') {
      const next = argv[i + 1];
      if (!next) throw new Error('Missing value for --app-id');
      explicitAppId = next.trim();
      i += 1;
    } else {
      throw new Error(`Invalid argument: ${arg}`);
    }
  }

  if (!mode) {
    throw new Error('Missing required mode: judge, marketplace, or --check');
  }
  return { mode, explicitAppId };
}

function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    usage();
    process.exit(1);
  }

  const { mode, explicitAppId } = parsed;

  if (!fs.existsSync(MANIFEST_PATH)) {
    console.error(`Manifest not found: ${MANIFEST_PATH}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(MANIFEST_PATH, 'utf8');
  let doc;
  try {
    doc = loadManifest(raw);
  } catch (err) {
    console.error(`Failed to parse manifest.yml: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  if (!doc.app || typeof doc.app !== 'object') {
    console.error('manifest.yml is missing required "app" section');
    process.exit(1);
  }

  if (mode === '--check') {
    const enabled = doc.app.licensing?.enabled;
    if (typeof enabled !== 'boolean') {
      console.error(`app.licensing.enabled must be a boolean, got: ${String(enabled)}`);
      process.exit(1);
    }
    console.log(enabled ? 'marketplace' : 'judge');
    process.exit(0);
  }

  const targetValue = mode === 'marketplace';
  let updated = replaceLicensingEnabled(raw, targetValue);

  if (updated === null) {
    if (!doc.app.licensing || typeof doc.app.licensing !== 'object' || Array.isArray(doc.app.licensing)) {
      doc.app.licensing = {};
    }
    doc.app.licensing.enabled = targetValue;
    updated = yaml.dump(doc, { lineWidth: -1, noRefs: true, quotingType: "'" });
  }

  // Optional app.id swap from --app-id or gitignored .env.deploy.local
  const envVars = loadEnvFile(ENV_DEPLOY_PATH);
  const envAppIdKey = mode === 'marketplace' ? 'MARKETPLACE_APP_ID' : 'JUDGE_APP_ID';
  const rawCandidateAppId = explicitAppId ?? envVars[envAppIdKey];
  let swappedAppId = null;

  if (rawCandidateAppId) {
    const normalized = normalizeAppId(rawCandidateAppId);
    if (!isUsableAppId(normalized)) {
      if (explicitAppId) {
        console.error(`Invalid --app-id format: ${rawCandidateAppId} (expected Forge app ARI or UUID)`);
        process.exit(1);
      }
      console.warn(`Skipping ${envAppIdKey} from .env.deploy.local (not a valid UUID/ARI yet).`);
    } else {
      const withAppId = replaceAppId(updated, normalized);
      if (withAppId !== null) {
        updated = withAppId;
      } else {
        const tmpDoc = loadManifest(updated);
        tmpDoc.app.id = normalized;
        updated = yaml.dump(tmpDoc, { lineWidth: -1, noRefs: true, quotingType: "'" });
      }
      swappedAppId = normalized;
    }
  }

  let verifiedDoc;
  try {
    verifiedDoc = loadManifest(updated);
  } catch (err) {
    console.error(`Updated manifest.yml failed YAML validation: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  if (verifiedDoc.app?.licensing?.enabled !== targetValue) {
    console.error(
      `Verification failed: expected app.licensing.enabled=${String(targetValue)}, got ${String(verifiedDoc.app?.licensing?.enabled)}`
    );
    process.exit(1);
  }
  if (swappedAppId && verifiedDoc.app?.id !== swappedAppId) {
    console.error(`Verification failed: expected app.id=${swappedAppId}, got ${String(verifiedDoc.app?.id)}`);
    process.exit(1);
  }

  fs.writeFileSync(MANIFEST_PATH, updated, 'utf8');

  const reparsed = loadManifest(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  if (reparsed.app?.licensing?.enabled !== targetValue) {
    console.error('Post-write verification failed for app.licensing.enabled');
    process.exit(1);
  }

  const appIdNote = swappedAppId ? `, app.id: ${swappedAppId}` : '';
  console.log(`Switched edition to ${mode} (app.licensing.enabled: ${String(targetValue)}${appIdNote})`);
}

main();
