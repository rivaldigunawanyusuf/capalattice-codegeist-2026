import React, { useCallback, useRef, useState } from 'react';
import {
  extractLedgerFromJson,
  verifyAuditChainLocally,
  type LocalChainVerificationDetail,
} from '../lib/hashChain';
import { shortHash } from '../lib/format';
import { Button, Lozenge, SectionMessage } from './AdsPrimitives';

export interface AuditChainVerifierProps {
  initialJson?: string;
}

export function AuditChainVerifier({ initialJson = '' }: AuditChainVerifierProps) {
  const [rawJson, setRawJson] = useState(initialJson);
  const [dragActive, setDragActive] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LocalChainVerificationDetail | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const runVerification = useCallback(async (text: string) => {
    setError(null);
    if (!text.trim()) {
      setError('Paste an EvidencePacket JSON or drop a downloaded .json audit pack first.');
      setResult(null);
      return;
    }
    setVerifying(true);
    try {
      const { capaKey, entries } = extractLedgerFromJson(text);
      const report = await verifyAuditChainLocally(entries, capaKey);
      setResult(report);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Unable to parse JSON audit pack.');
    } finally {
      setVerifying(false);
    }
  }, []);

  const handleFile = useCallback(
    async (file: File) => {
      const text = await file.text();
      setRawJson(text);
      await runVerification(text);
    },
    [runVerification]
  );

  const simulateTamper = () => {
    if (!rawJson.trim()) return;
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.auditLedger)
          ? (parsed.auditLedger as Record<string, unknown>[])
          : null;
      if (!list || list.length === 0) return;
      const targetIdx = Math.min(1, list.length - 1);
      const entry = list[targetIdx] as Record<string, unknown>;
      const payload = (entry.payload as Record<string, unknown>) ?? {};
      entry.payload = { ...payload, tamperedFlag: true };
      const mutated = JSON.stringify(parsed, null, 2);
      setRawJson(mutated);
      void runVerification(mutated);
    } catch {
      setError('Cannot simulate tamper on invalid JSON.');
    }
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void handleFile(file);
        }}
        className={`rounded-[8px] border-2 border-dashed p-4 text-center transition-colors ${
          dragActive
            ? 'border-[var(--ds-link)] bg-[var(--ds-background-brand-subtlest)]'
            : 'border-[var(--ds-border-bold)] bg-[var(--ds-surface-sunken)]'
        }`}
      >
        <div className="text-[13px] font-semibold text-[var(--ds-text)]">
          Drop EvidencePacket JSON to Verify Locally (Web Crypto SHA-256)
        </div>
        <p className="mt-1 mb-2 text-[11px] text-[var(--ds-text-subtle)]">
          Zero external backend: recomputes canonical sorted-key compact JSON chain directly in your browser.
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
        <Button size="compact" onClick={() => fileInputRef.current?.click()}>
          Choose .json File
        </Button>
      </div>

      <label className="block text-[11px] font-semibold text-[var(--ds-text-subtle)]">
        Audit Pack JSON Payload
        <textarea
          value={rawJson}
          onChange={(e) => setRawJson(e.target.value)}
          rows={6}
          spellCheck={false}
          placeholder='{"capa":{"capaKey":"CAPA-101"},"auditLedger":[...]}'
          className="mt-1 w-full rounded-[6px] border border-[var(--ds-border-bold)] bg-[var(--ds-surface)] p-2.5 font-mono text-[11px] leading-4 text-[var(--ds-text)]"
        />
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <Button data-testid="btn-verify-chain" appearance="primary" size="compact" disabled={verifying} onClick={() => void runVerification(rawJson)}>
          {verifying ? 'Hashing…' : 'Verify Hash Chain'}
        </Button>
        <Button data-testid="btn-simulate-tamper" size="compact" disabled={!rawJson.trim()} onClick={simulateTamper}>
          Test Tamper Detection
        </Button>
        <Button
          size="compact"
          appearance="subtle"
          onClick={() => {
            setRawJson('');
            setResult(null);
            setError(null);
          }}
        >
          Clear
        </Button>
      </div>

      {error && (
        <SectionMessage appearance="error" title="Verification error">
          {error}
        </SectionMessage>
      )}

      {result && (
        <div className="space-y-2">
          <SectionMessage
            appearance={result.chainValid ? 'success' : 'error'}
            title={
              result.chainValid
                ? `Chain Integrity Valid: ${result.capaKey} (${result.entryCount} entries)`
                : `TAMPER DETECTED: Broken at seq #${result.brokenAtSeq}`
            }
          >
            <div className="font-mono text-[11px]">
              Head: {shortHash(result.headHash, 14, 10)} · Genesis: {shortHash(result.genesisHash, 10, 6)}
            </div>
          </SectionMessage>

          <div className="overflow-x-auto rounded-[6px] border border-[var(--ds-border)]">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead>
                <tr className="bg-[var(--ds-surface-sunken)] text-[var(--ds-text-subtlest)]">
                  <th className="border-b border-[var(--ds-border)] px-2.5 py-1.5 font-semibold">Seq</th>
                  <th className="border-b border-[var(--ds-border)] px-2.5 py-1.5 font-semibold">Event</th>
                  <th className="border-b border-[var(--ds-border)] px-2.5 py-1.5 font-semibold">Recorded SHA-256</th>
                  <th className="border-b border-[var(--ds-border)] px-2.5 py-1.5 font-semibold">Computed SHA-256</th>
                  <th className="border-b border-[var(--ds-border)] px-2.5 py-1.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr
                    key={row.seq}
                    className={
                      row.valid
                        ? 'bg-[var(--ds-surface)]'
                        : 'bg-[var(--ds-background-danger)] font-semibold'
                    }
                  >
                    <td className="border-b border-[var(--ds-border)] px-2.5 py-1.5 font-mono tabular-nums">
                      #{row.seq}
                    </td>
                    <td className="border-b border-[var(--ds-border)] px-2.5 py-1.5 font-mono">
                      {row.eventType}
                    </td>
                    <td className="border-b border-[var(--ds-border)] px-2.5 py-1.5 font-mono">
                      {shortHash(row.recordedHash, 8, 6)}
                    </td>
                    <td className="border-b border-[var(--ds-border)] px-2.5 py-1.5 font-mono">
                      {shortHash(row.computedHash, 8, 6)}
                    </td>
                    <td className="border-b border-[var(--ds-border)] px-2.5 py-1.5">
                      <Lozenge appearance={row.valid ? 'success' : 'removed'} isBold={!row.valid}>
                        {row.valid ? 'MATCH' : row.hashMatches ? 'LINK BROKEN' : 'MISMATCH'}
                      </Lozenge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
