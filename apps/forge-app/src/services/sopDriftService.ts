import {
  classifySopDrift,
  computeSopSha256,
  type AuditLedgerEntry,
  type SopSnapshot,
} from '@capalattice/domain-rules';
import type { CapaRepository } from '../db/repositories';
import { getPageById, type ConfluencePage } from './confluenceClient';

export type ConfluencePageFetcher = (pageId: string) => Promise<Pick<ConfluencePage, 'id' | 'title' | 'version' | 'storageBody'>>;

export interface SopDriftCheckResult {
  capaId: string;
  checkedCount: number;
  driftedCount: number;
  snapshots: SopSnapshot[];
  errors: Array<{ confluencePageId: string; message: string }>;
}

export interface RebaselineSopInput {
  snapshotId?: string;
  capaId: string;
  confluencePageId: string;
  sopCode: string;
  sopTitle: string;
  version: number;
  rawBody: string;
  actorAccountId: string;
  nowIsoUtc?: string;
}

export interface RebaselineSopResult {
  snapshot: SopSnapshot;
  ledgerEntry: AuditLedgerEntry;
}

export interface ConfluencePageUpdatedResult {
  confluencePageId: string;
  version: number;
  latestSha256: string;
  updatedSnapshots: SopSnapshot[];
  flaggedLedgerEntries: AuditLedgerEntry[];
}

function generateId(prefix: string): string {
  const randomUuid =
    typeof globalThis !== 'undefined' && typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${randomUuid}`.slice(0, 36);
}

export async function checkCapaSopDrift(
  repo: CapaRepository,
  capaId: string,
  pageFetcher: ConfluencePageFetcher = (id) => getPageById(id, 'app'),
  nowIsoUtc: string = new Date().toISOString(),
): Promise<SopDriftCheckResult> {
  const existingSnapshots = await repo.listSopSnapshots(capaId);
  const updatedSnapshots: SopSnapshot[] = [];
  const errors: Array<{ confluencePageId: string; message: string }> = [];
  let driftedCount = 0;

  for (const snapshot of existingSnapshots) {
    try {
      const page = await pageFetcher(snapshot.confluencePageId);
      const latestSha256 = computeSopSha256(page.storageBody);
      const driftStatus = classifySopDrift(snapshot.baselineSha256, latestSha256);

      const updated: SopSnapshot = {
        ...snapshot,
        sopTitle: page.title || snapshot.sopTitle,
        latestVersion: page.version,
        latestSha256,
        driftStatus,
        lastCheckedAtUtc: nowIsoUtc,
      };
      await repo.upsertSopSnapshot(updated);
      updatedSnapshots.push(updated);

      if (driftStatus === 'DRIFT_DETECTED') {
        driftedCount += 1;
      }
    } catch (err) {
      errors.push({
        confluencePageId: snapshot.confluencePageId,
        message: err instanceof Error ? err.message : String(err),
      });
      updatedSnapshots.push(snapshot);
      if (snapshot.driftStatus === 'DRIFT_DETECTED') {
        driftedCount += 1;
      }
    }
  }

  return {
    capaId,
    checkedCount: existingSnapshots.length,
    driftedCount,
    snapshots: updatedSnapshots,
    errors,
  };
}

export async function rebaselineSopSnapshot(
  repo: CapaRepository,
  input: RebaselineSopInput,
): Promise<RebaselineSopResult> {
  const nowIsoUtc = input.nowIsoUtc ?? new Date().toISOString();
  const sha256 = computeSopSha256(input.rawBody);

  const existingSnapshots = await repo.listSopSnapshots(input.capaId);
  const matched = existingSnapshots.find(
    (s) =>
      (input.snapshotId && s.id === input.snapshotId) ||
      s.confluencePageId === input.confluencePageId,
  );

  const snapshot: SopSnapshot = {
    id: input.snapshotId ?? matched?.id ?? generateId('sop'),
    capaId: input.capaId,
    confluencePageId: input.confluencePageId,
    sopCode: input.sopCode,
    sopTitle: input.sopTitle,
    baselineVersion: input.version,
    baselineSha256: sha256,
    latestVersion: input.version,
    latestSha256: sha256,
    driftStatus: 'SYNCED',
    lastCheckedAtUtc: nowIsoUtc,
  };

  await repo.upsertSopSnapshot(snapshot);

  const ledgerEntry = await repo.appendLedgerEvent({
    id: generateId('led'),
    capaId: input.capaId,
    eventType: 'SOP_BASELINE_PINNED',
    actorAccountId: input.actorAccountId,
    payload: {
      snapshotId: snapshot.id,
      confluencePageId: snapshot.confluencePageId,
      sopCode: snapshot.sopCode,
      baselineVersion: snapshot.baselineVersion,
      baselineSha256: snapshot.baselineSha256,
      driftStatus: snapshot.driftStatus,
    },
    recordedAtUtc: nowIsoUtc,
  });

  return { snapshot, ledgerEntry };
}

export async function handleConfluencePageUpdated(
  repo: CapaRepository,
  pageId: string,
  version: number,
  rawBody: string,
  actorAccountId: string,
  nowIsoUtc: string = new Date().toISOString(),
): Promise<ConfluencePageUpdatedResult> {
  const latestSha256 = computeSopSha256(rawBody);
  const matchingSnapshots = await repo.listSopSnapshotsByPageId(pageId);

  const updatedSnapshots: SopSnapshot[] = [];
  const flaggedLedgerEntries: AuditLedgerEntry[] = [];

  for (const snapshot of matchingSnapshots) {
    const driftStatus = classifySopDrift(snapshot.baselineSha256, latestSha256);
    const updated: SopSnapshot = {
      ...snapshot,
      latestVersion: version,
      latestSha256,
      driftStatus,
      lastCheckedAtUtc: nowIsoUtc,
    };

    await repo.upsertSopSnapshot(updated);
    updatedSnapshots.push(updated);

    if (driftStatus === 'DRIFT_DETECTED') {
      const ledgerEntry = await repo.appendLedgerEvent({
        id: generateId('led'),
        capaId: snapshot.capaId,
        eventType: 'SOP_DRIFT_FLAGGED',
        actorAccountId,
        payload: {
          snapshotId: snapshot.id,
          confluencePageId: pageId,
          sopCode: snapshot.sopCode,
          baselineVersion: snapshot.baselineVersion,
          baselineSha256: snapshot.baselineSha256,
          latestVersion: version,
          latestSha256,
          driftStatus,
        },
        recordedAtUtc: nowIsoUtc,
      });
      flaggedLedgerEntries.push(ledgerEntry);
    }
  }

  return {
    confluencePageId: pageId,
    version,
    latestSha256,
    updatedSnapshots,
    flaggedLedgerEntries,
  };
}
