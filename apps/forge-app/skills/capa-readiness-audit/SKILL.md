---
name: capa-readiness-audit
description: Inspect active CAPA/FMEA safety context, validate fault-tree RCA depth, detect recurrence clusters, verify Confluence SOP SHA-256 drift and audit-ledger integrity, run deterministic transition gates, record AI-coding provenance attestations, and draft read-only audit packets.
compatibility: Works with Atlassian Rovo Studio (rovo:skill) and third-party MCP clients (Cursor, Claude Code, VS Code Copilot) connected to https://mcp.atlassian.com/forge/<APP_UUID>.
allowed-tools: get-active-capa-context evaluate-capa-gate validate-fault-tree-rca check-recurrence-clusters verify-sop-drift verify-audit-ledger-chain record-ai-provenance draft-audit-packet
license: Apache-2.0
---

# CapaLattice Regulated Change & AI-Provenance Skill

Follow this mandatory workflow when investigating a CAPA, planning a regulated fix, verifying audit readiness, or submitting AI-assisted code changes.

## 1. Pre-Flight Safety & Drift Check
1. Call `get-active-capa-context` with `{ capaKeyOrIssueKey }` before making code or process changes (accepts CAPA keys like `CAPA-101` or Jira issue keys like `MED-8`).
2. Call `verify-sop-drift` with `{ capaKey }` to confirm linked Confluence SOP/DHF pages match their pinned SHA-256 baselines.
3. If `initialRpn >= 200` (**CRITICAL**) or `driftStatus` is `DRIFT_DETECTED`, alert the user immediately before modifying code.

## 2. Deterministic Gate & Fault-Tree Verification
1. Call `evaluate-capa-gate` to compute the authoritative FSM transition verdict. **Never invent or override verdicts.**
2. Call `validate-fault-tree-rca` to verify causal depth (`>= 2`), cycle freedom, orphan nodes, systemic categories (`PROCESS`, `DESIGN`, `TOOLING`, `TEST_GAP`, `SOP_GAP`), and anti-superficial RCA checks.
3. Quote violation codes and regulatory clauses verbatim (`ISO 13485:2016 §8.5.2`, `21 CFR §820.100`, `21 CFR Part 11`, `IEC 62304`, `EU DORA Art. 9(4)(e)`).
4. If an RCA cites `"human error"` or `"retrain operator"`, ask targeted 5-Why questions to identify a systemic node instead of blaming an operator.

## 3. Canonical Tool Reference & Parameter Schemas

All 8 tools are read-only (`GET`) except `record-ai-provenance` (`CREATE`).

| Tool Key | Method | Parameters | Purpose |
| --- | --- | --- | --- |
| `get-active-capa-context` | `GET` | `{ capaKeyOrIssueKey: string }` | Load CAPA record, policy pack, FMEA, fault-tree counts, SOP drift summary, and AI provenance status by CAPA key (e.g. `CAPA-101`) or linked Jira issue key (e.g. `MED-8`). |
| `evaluate-capa-gate` | `GET` | `{ capaKey: string, toState?: CapaFsmState }` | Run deterministic policy gate for `toState` (defaults to the next lifecycle state). |
| `validate-fault-tree-rca` | `GET` | `{ capaKey: string }` | Validate Fault-Tree DAG depth, cycles, orphans, systemic nodes, and anti-superficial phrasing. |
| `check-recurrence-clusters` | `GET` | `{ componentKey?: string, windowDays?: number }` | Compute rolling 30/90-day nonconformance recurrence clusters and escalation flags. |
| `verify-sop-drift` | `GET` | `{ capaKey: string }` | Compare pinned baseline vs. latest SHA-256 digests for linked Confluence SOP/DHF pages. |
| `verify-audit-ledger-chain` | `GET` | `{ capaKey: string }` | Cryptographically verify the append-only SHA-256 hash-chained audit ledger (`chainValid`, `headHash`). |
| `record-ai-provenance` | `CREATE` | `{ capaKey: string, agentName: string, modelId: string, promptDigestSha256: string, testsPassed: boolean, summary: string, filesTouched?: string, jiraIssueKey?: string }` | Persist an AI-coding attestation (`filesTouched` is a comma-separated string of relative file paths; `submitterAccountId` is derived strictly from Forge `context.accountId`) and append `AI_PROVENANCE_ATTESTED` to the ledger. |
| `draft-audit-packet` | `GET` | `{ capaKey: string }` | Return a complete read-only `EvidencePacket` with gate verdict, ledger entries, and integrity report. |

## 4. AI-Coding Provenance Rules (`record-ai-provenance`)
1. Compute `promptDigestSha256` locally as a **64-character lowercase hex SHA-256 digest** of the task prompt.
2. **Do NOT send raw proprietary source code, secrets, or full prompts** in any field.
3. Set `testsPassed: true` **only** after automated verification tests actually ran and passed.
4. `submitterAccountId` is bound server-side from the authenticated Atlassian caller (`context.accountId`); caller-supplied actor IDs are ignored.

## 5. Human Authority Boundary (Hard Prohibition)
- **No tool in this skill can mark a CAPA `CLOSED`, record a QA electronic signature, or bypass 21 CFR Part 11 Segregation of Duties.**
- `investigatorAccountId` and `implementerAccountId` must remain distinct from `qaApproverAccountId`.
- When reporting audit readiness, call `verify-audit-ledger-chain` or `draft-audit-packet` and present `chainValid`, `entryCount`, and `headHash` verbatim.
