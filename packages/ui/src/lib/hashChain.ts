import {
  GENESIS_PREV_HASH,
  type AuditLedgerEntry,
  type ChainVerificationReport,
} from '../types/contracts';

/**
 * Recursively sorts object keys alphabetically and serializes to compact JSON.
 * Matches the backend canonicalizer 1:1 so browser SHA-256 verification produces
 * identical digests to Forge SQL and the CLI audit verifier.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'boolean' || typeof value === 'number') {
    return JSON.stringify(value);
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort();
    const pairs = sortedKeys
      .filter((key) => record[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
    return `{${pairs.join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function entryHashPreimage(entry: {
  prevEntryHash: string;
  actorAccountId: string;
  capaId: string;
  eventType: string;
  payload: Record<string, unknown>;
  recordedAtUtc: string;
  seq: number;
}): string {
  const canonicalPayload = canonicalJson({
    actorAccountId: entry.actorAccountId,
    capaId: entry.capaId,
    eventType: entry.eventType,
    payload: entry.payload,
    recordedAtUtc: entry.recordedAtUtc,
    seq: entry.seq,
  });
  return `${entry.prevEntryHash}|${canonicalPayload}`;
}

export interface LocalChainVerificationDetail extends ChainVerificationReport {
  rows: Array<{
    seq: number;
    eventType: string;
    recordedHash: string;
    computedHash: string;
    prevMatches: boolean;
    hashMatches: boolean;
    valid: boolean;
  }>;
  error?: string;
}

/**
 * Verifies an audit ledger hash chain locally in the browser using Web Crypto API.
 * Accepts either a full EvidencePacket JSON object or a raw AuditLedgerEntry[].
 */
export async function verifyAuditChainLocally(
  entries: AuditLedgerEntry[],
  capaKey = 'AUDIT-PACK'
): Promise<LocalChainVerificationDetail> {
  const ordered = [...entries].sort((a, b) => a.seq - b.seq);
  const rows: LocalChainVerificationDetail['rows'] = [];
  let expectedPrev = GENESIS_PREV_HASH;
  let brokenAtSeq: number | undefined;

  for (const entry of ordered) {
    const prevMatches = entry.prevEntryHash === expectedPrev;
    const computedHash = await sha256Hex(
      entryHashPreimage({
        prevEntryHash: entry.prevEntryHash,
        actorAccountId: entry.actorAccountId,
        capaId: entry.capaId,
        eventType: entry.eventType,
        payload: entry.payload ?? {},
        recordedAtUtc: entry.recordedAtUtc,
        seq: entry.seq,
      })
    );
    const hashMatches = computedHash === entry.entryHash;
    const valid = prevMatches && hashMatches;
    if (!valid && brokenAtSeq === undefined) {
      brokenAtSeq = entry.seq;
    }
    rows.push({
      seq: entry.seq,
      eventType: entry.eventType,
      recordedHash: entry.entryHash,
      computedHash,
      prevMatches,
      hashMatches,
      valid,
    });
    expectedPrev = entry.entryHash;
  }

  return {
    capaKey,
    entryCount: ordered.length,
    chainValid: ordered.length > 0 && brokenAtSeq === undefined,
    genesisHash: ordered[0]?.prevEntryHash ?? GENESIS_PREV_HASH,
    headHash: ordered[ordered.length - 1]?.entryHash ?? GENESIS_PREV_HASH,
    brokenAtSeq,
    verifiedAtUtc: new Date().toISOString(),
    rows,
  };
}

/**
 * Parses either an EvidencePacket JSON payload or an AuditLedgerEntry array.
 */
export function extractLedgerFromJson(rawJson: string): {
  capaKey: string;
  entries: AuditLedgerEntry[];
} {
  const parsed: unknown = JSON.parse(rawJson);
  if (Array.isArray(parsed)) {
    return {
      capaKey: 'RAW-LEDGER',
      entries: parsed as AuditLedgerEntry[],
    };
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.auditLedger)) {
      const capaObj = obj.capa as Record<string, unknown> | undefined;
      return {
        capaKey: typeof capaObj?.capaKey === 'string' ? capaObj.capaKey : 'EVIDENCE-PACKET',
        entries: obj.auditLedger as AuditLedgerEntry[],
      };
    }
    if (Array.isArray(obj.entries)) {
      return {
        capaKey: typeof obj.capaKey === 'string' ? obj.capaKey : 'EVIDENCE-PACKET',
        entries: obj.entries as AuditLedgerEntry[],
      };
    }
  }
  throw new Error('Expected an EvidencePacket JSON object with "auditLedger" or a raw ledger array.');
}
