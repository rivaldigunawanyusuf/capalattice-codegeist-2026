/**
 * Deterministic SOP content normalization, SHA-256 fingerprinting,
 * and baseline-vs-latest drift classification.
 */

import type { SopDriftStatus } from './contracts.js';
import { sha256HexSync } from './ledger.js';

const NAMED_HTML_ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&(nbsp|amp|lt|gt|quot|apos|#39);/gi, (match) => {
      return NAMED_HTML_ENTITIES[match.toLowerCase()] ?? match;
    })
    .replace(/&#(\d+);/g, (_match, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : _match;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : _match;
    });
}

/**
 * Strips HTML / Confluence storage XML tags, decodes common entities,
 * collapses whitespace runs to single spaces, and trims ends.
 */
export function normalizeSopContent(htmlOrText: string): string {
  const withoutScripts = htmlOrText
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
  const withoutTags = withoutScripts.replace(/<[^>]*>/g, ' ');
  const decoded = decodeHtmlEntities(withoutTags);
  return decoded.replace(/\s+/g, ' ').trim();
}

export function computeSopSha256(htmlOrText: string): string {
  return sha256HexSync(normalizeSopContent(htmlOrText));
}

export function classifySopDrift(
  baselineSha256?: string | null,
  latestSha256?: string | null,
): SopDriftStatus {
  const baseline = baselineSha256?.trim().toLowerCase() ?? '';
  const latest = latestSha256?.trim().toLowerCase() ?? '';

  if (baseline.length === 0 || latest.length === 0) {
    return 'UNVERIFIED';
  }
  return baseline === latest ? 'SYNCED' : 'DRIFT_DETECTED';
}
