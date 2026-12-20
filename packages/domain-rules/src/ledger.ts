/**
 * Tamper-evident append-only SHA-256 hash-chained audit ledger.
 * Implements a pure-TypeScript FIPS-180-4 SHA-256 so browser Custom UI
 * bundles can verify hash chains synchronously with zero Node.js imports.
 */

import {
  GENESIS_PREV_HASH,
  type AuditLedgerEntry,
  type ChainVerificationReport,
  type LedgerEventType,
} from './contracts.js';

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const UTF8_ENCODER = new TextEncoder();

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Pure-TS synchronous FIPS-180-4 SHA-256 returning lowercase 64-char hex.
 */
export function sha256HexSync(input: string): string {
  const raw = UTF8_ENCODER.encode(input);
  const bitLength = raw.length * 8;

  // Pad with 0x80, zero bytes, and 64-bit big-endian bit length.
  const paddedLength = Math.ceil((raw.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(raw);
  padded[raw.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLength / 0x100000000);
  const lowBits = bitLength >>> 0;
  view.setUint32(paddedLength - 8, highBits, false);
  view.setUint32(paddedLength - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Async SHA-256 preferring Web Crypto SubtleCrypto when available.
 */
export async function sha256HexAsync(input: string): Promise<string> {
  const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
  if (subtle && typeof subtle.digest === 'function') {
    const encoded = UTF8_ENCODER.encode(input);
    const digest = await subtle.digest('SHA-256', encoded);
    return bytesToHex(new Uint8Array(digest));
  }
  return sha256HexSync(input);
}

/**
 * Canonical compact UTF-8 JSON serializer (RFC-8785 subset):
 * - Recursively sorts object keys lexicographically
 * - Omits undefined/function/symbol object properties
 * - Emits compact JSON with no insignificant whitespace
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'null';
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => {
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') {
        return 'null';
      }
      return canonicalizeJson(item);
    });
    return `[${items.join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const pairs: string[] = [];
    for (const key of keys) {
      const prop = record[key];
      if (prop === undefined || typeof prop === 'function' || typeof prop === 'symbol') {
        continue;
      }
      pairs.push(`${JSON.stringify(key)}:${canonicalizeJson(prop)}`);
    }
    return `{${pairs.join(',')}}`;
  }
  return 'null';
}

export interface LedgerHashFields {
  actorAccountId: string;
  capaId: string;
  eventType: LedgerEventType;
  payload: Record<string, unknown>;
  recordedAtUtc: string;
  seq: number;
}

export function computeLedgerEntryHash(prevEntryHash: string, fields: LedgerHashFields): string {
  const canonical = canonicalizeJson({
    actorAccountId: fields.actorAccountId,
    capaId: fields.capaId,
    eventType: fields.eventType,
    payload: fields.payload,
    recordedAtUtc: fields.recordedAtUtc,
    seq: fields.seq,
  });
  return sha256HexSync(`${prevEntryHash}|${canonical}`);
}

export interface CreateLedgerEntryInput extends LedgerHashFields {
  id: string;
  prevEntryHash: string;
}

export function createLedgerEntry(input: CreateLedgerEntryInput): AuditLedgerEntry {
  const entryHash = computeLedgerEntryHash(input.prevEntryHash, {
    actorAccountId: input.actorAccountId,
    capaId: input.capaId,
    eventType: input.eventType,
    payload: input.payload,
    recordedAtUtc: input.recordedAtUtc,
    seq: input.seq,
  });

  return {
    id: input.id,
    capaId: input.capaId,
    seq: input.seq,
    eventType: input.eventType,
    actorAccountId: input.actorAccountId,
    payload: input.payload,
    prevEntryHash: input.prevEntryHash,
    entryHash,
    recordedAtUtc: input.recordedAtUtc,
  };
}

export function verifyAuditLedgerChain(
  capaKey: string,
  entries: AuditLedgerEntry[],
  genesisHash: string = GENESIS_PREV_HASH,
  verifiedAtUtc: string = new Date().toISOString(),
): ChainVerificationReport {
  if (entries.length === 0) {
    return {
      capaKey,
      entryCount: 0,
      chainValid: true,
      genesisHash,
      headHash: genesisHash,
      verifiedAtUtc,
    };
  }

  let expectedPrevHash = genesisHash;
  let expectedSeq = 1;

  for (const entry of entries) {
    if (entry.seq !== expectedSeq) {
      return {
        capaKey,
        entryCount: entries.length,
        chainValid: false,
        genesisHash,
        headHash: entries[entries.length - 1].entryHash,
        brokenAtSeq: entry.seq,
        verifiedAtUtc,
      };
    }

    if (entry.prevEntryHash !== expectedPrevHash) {
      return {
        capaKey,
        entryCount: entries.length,
        chainValid: false,
        genesisHash,
        headHash: entries[entries.length - 1].entryHash,
        brokenAtSeq: entry.seq,
        verifiedAtUtc,
      };
    }

    const recomputedHash = computeLedgerEntryHash(entry.prevEntryHash, {
      actorAccountId: entry.actorAccountId,
      capaId: entry.capaId,
      eventType: entry.eventType,
      payload: entry.payload,
      recordedAtUtc: entry.recordedAtUtc,
      seq: entry.seq,
    });

    if (recomputedHash !== entry.entryHash) {
      return {
        capaKey,
        entryCount: entries.length,
        chainValid: false,
        genesisHash,
        headHash: entries[entries.length - 1].entryHash,
        brokenAtSeq: entry.seq,
        verifiedAtUtc,
      };
    }

    expectedPrevHash = entry.entryHash;
    expectedSeq += 1;
  }

  return {
    capaKey,
    entryCount: entries.length,
    chainValid: true,
    genesisHash,
    headHash: expectedPrevHash,
    verifiedAtUtc,
  };
}
