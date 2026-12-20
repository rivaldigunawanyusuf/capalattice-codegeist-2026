# Atlassian Codegeist 2026: Judge Testing & Verification Guide

> **No external servers, no API keys, no tunnels, and no manual Jira ticket creation required.** CapaLattice runs 100% natively on Atlassian Forge (`nodejs26.x`, `arm64`, isolated Forge SQL) with zero outbound user-data egress.

This document is isolated in its own commit so it can be reverted cleanly after judging without affecting product documentation. For general production installation and administration, see [`INSTALLATION.md`](INSTALLATION.md).

---

## Judge Quick-Links

| Resource | Link / Identifier |
| :--- | :--- |
| **1-Click Unlisted Forge Install (Jira + Confluence)** | [Install Judge Edition](https://developer.atlassian.com/console/install/dfddff6d-4b86-4877-8dc2-46d45118d00d?signature=AYABeAgg31NkjfMM13vOQ5uG06wAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBu1XMj9zFmNsGbmWfRZ1p6gAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOfJcZi%2Bz2e6%2BHMNagIBEIA7VagZHtr6shSoe7BdRiBj3k89%2B3G0SbvOhUOBKBAoL7WBA4jhpPXNaVVXWcbeaPdBnrgfJ1NCWZEHMK8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGMipoGQy4Yj9eUmhBou8%2FyAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMW3nCaRiB602lB%2FXtAgEQgDujvJIg%2Bs%2FcGzpPM3yBfIgSQ9VV8axJo9bljEMNP2k01AVsdwvs6wzSD%2BqEp6SKWQ8D5%2FEMngAvuxFFWAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAaoDYjUUApsc2GHuoKnmMdIAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxoGyj2k3h49UTnOJ4CARCAO0gnd7eZ6xQBdtOg6nujJnqfRPRYTdnB12hScwySJiM%2BPnDxLRqC3kp6vgHLvakwIZ9TfmlnD0CeDOGOAgAAAAAMAAAQAAAAAAAAAAAAAAAAAEmDrybrtAr0KA0%2BmctIvfP%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJFTUNmCAj%2FX5FiX%2BV3QfgYaVdCBlh%2FectZ0dMkS72I8VT4Yt7B8n%2BT3evo58Y0985zNjcnwjkbhckFu5x%2F%2F27aZhc%3D&product=jira&product=confluence) |
| **Judge Edition App ID (`licensing.enabled: false`)** | `ari:cloud:ecosystem::app/dfddff6d-4b86-4877-8dc2-46d45118d00d` (*Runs on Atlassian* eligible) |
| **Live Atlassian MCP Endpoint (`rovo:mcp`)** | `https://mcp.atlassian.com/forge/dfddff6d-4b86-4877-8dc2-46d45118d00d` |
| **Open-Source Raw `SKILL.md`** | [`capa-readiness-audit/SKILL.md`](https://raw.githubusercontent.com/rivaldigunawanyusuf/capalattice-codegeist-2026/main/apps/forge-app/skills/capa-readiness-audit/SKILL.md) |
| **Full Admin & Self-Deploy Guide** | [`docs/INSTALLATION.md`](INSTALLATION.md) |
| **Marketplace Edition App ID (`licensing.enabled: true`)** | `ari:cloud:ecosystem::app/ce8430e6-2739-4b9c-a919-fc4f06c278c6` *(separate registration so the judge link stays valid)* |

**Submission Category:** *Apps for Specialized Industries*  
**Primary Submitted Bonus Prize:** *Best app with Atlassian MCP*  
**Additional Supported Modules:** `rovo:agent` / `rovo:skill` / `action` (Rovo QA Investigator), Teamwork Graph curated `queryKey` integration, and a dedicated Marketplace Edition App ID above

---

## Step 0: Install CapaLattice (Judge Edition, Unlisted)

Click the unlisted **Forge Sharing Installation Link** below and install onto an Atlassian Cloud site with **Jira required** (and **Confluence and Rovo recommended** on the same site to test live SOP SHA-256 drift and the Rovo QA Investigator agent):

```text
https://developer.atlassian.com/console/install/dfddff6d-4b86-4877-8dc2-46d45118d00d?signature=AYABeAgg31NkjfMM13vOQ5uG06wAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBu1XMj9zFmNsGbmWfRZ1p6gAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOfJcZi%2Bz2e6%2BHMNagIBEIA7VagZHtr6shSoe7BdRiBj3k89%2B3G0SbvOhUOBKBAoL7WBA4jhpPXNaVVXWcbeaPdBnrgfJ1NCWZEHMK8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGMipoGQy4Yj9eUmhBou8%2FyAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMW3nCaRiB602lB%2FXtAgEQgDujvJIg%2Bs%2FcGzpPM3yBfIgSQ9VV8axJo9bljEMNP2k01AVsdwvs6wzSD%2BqEp6SKWQ8D5%2FEMngAvuxFFWAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAaoDYjUUApsc2GHuoKnmMdIAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxoGyj2k3h49UTnOJ4CARCAO0gnd7eZ6xQBdtOg6nujJnqfRPRYTdnB12hScwySJiM%2BPnDxLRqC3kp6vgHLvakwIZ9TfmlnD0CeDOGOAgAAAAAMAAAQAAAAAAAAAAAAAAAAAEmDrybrtAr0KA0%2BmctIvfP%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJFTUNmCAj%2FX5FiX%2BV3QfgYaVdCBlh%2FectZ0dMkS72I8VT4Yt7B8n%2BT3evo58Y0985zNjcnwjkbhckFu5x%2F%2F27aZhc%3D&product=jira&product=confluence
```

*(App ID: `ari:cloud:ecosystem::app/dfddff6d-4b86-4877-8dc2-46d45118d00d`, `app.licensing.enabled: false`, Runs on Atlassian eligible.)*

---

## 5-Step Live Walkthrough (~3 Minutes)

### Step 1: Click 1-Click Sandbox Seeder (~20 sec)
1. Open any Jira project on your test site (a **Company-managed** Jira Software project lets you also inspect workflow validators).
2. Click **CapaLattice** in the left project navigation sidebar.
3. On the welcome card, check **Also create live Jira issues & Confluence SOP sample pages (optional)** and click **Seed Regulated Sandbox**.
4. Confirm 4 multi-vertical scenarios load into Forge SQL with **11 pre-verified SHA-256 hash-chained ledger entries**, plus 3 live Jira issues (`CAPA-101`, `CAPA-102`, `CAPA-204`) and 3 live Confluence SOP pages (`SOP-ALM-04`, `SOP-BAT-02`, `SOP-PAY-09`).

### Step 2: Test Deterministic Anti-"Human Error" Gate & Workflow Validator (~40 sec)
1. Open the seeded **`CAPA-101`** Jira issue and expand the **CapaLattice CAPA Gate** Issue Panel.
2. Observe **TRANSITION BLOCKED** with 4 exact regulatory violations (`RCA_SUPERFICIAL_HUMAN_ERROR`, `FAULT_TREE_DEPTH_TOO_SHALLOW`, `SOP_DRIFT_DETECTED`, `SOD_VIOLATION_PART11`).
3. Switch to the **Fault-Tree** tab (toggle between **Graph + List** views to inspect the live interactive **SVG Fault-Tree DAG**). Click **+ Add Node**, pick category **Design**, enter a systemic engineering barrier, and click **Save Node**. Click **Re-evaluate Gate** to watch the DAG upgrade live from a 2-node blocked draft to a 3-node systemic barrier and verify the gate status recalculates.
4. *(Optional)* In **Project Settings > Workflows > Edit Workflow > Add Rule**, verify **CapaLattice CAPA Gate Validator** opens its native Custom UI configuration dialog.

### Step 3: Update FMEA RPN & Promote Recurrence Cluster (~35 sec)
1. Inside `CAPA-101`, open the **FMEA SxOxD** tab, adjust Residual values (for example `S=8, O=3, D=3` -> **RPN 72**), and click **Save Residual FMEA**. Notice the Audit Ledger sequence counter increments immediately and persists across page reloads.
2. Return to **CapaLattice** in the project sidebar, open **Recurrence & FMEA**, locate **`NC-CLUSTER-09`** (4 BLE pairing complaints in 22 days), and click **Promote** to escalate the cluster into a formal draft CAPA.

### Step 4: Trigger Live Confluence SOP SHA-256 Drift (~35 sec)
1. Open the seeded **`SOP-BAT-02`** page in Confluence and click **CapaLattice SOP Seal** under the page title. Confirm it starts as **SYNCED** (`v1 -> v1`) with `CAPA-102` marked **Clear**.
2. Click **Edit**, append a line of text, and click **Update**.
3. Re-open **CapaLattice SOP Seal**: the `avi:confluence:updated:page` trigger automatically recomputed the SHA-256 content hash, flipping status to **DRIFT DETECTED** (`v1 -> v2`) and marking linked `CAPA-102` as **Gate Blocked**. Click **Re-baseline** when ready to re-pin.

### Step 5: Verify SHA-256 Hash Chain & 1-Byte Tamper Detection (~30 sec)
1. Open **CapaLattice** project page -> **Audit Ledger & Tamper Verifier** tab.
2. Click **Load CAPA-101 Packet**, then click **Verify Hash Chain**. Confirm **`Chain Integrity Valid: CAPA-101`** with `MATCH` on every row.
3. Click **Test Tamper Detection** (or export the JSON, alter 1 character manually, and drag-and-drop it back in). Confirm immediate **`TAMPER DETECTED: Broken at seq #2`** showing the exact `MISMATCH` hash comparison.

---

## Optional Bonus Verification

### 1. Atlassian MCP (`rovo:mcp`) + Open-Source `SKILL.md`
External MCP exposure is disabled by default on Atlassian Cloud sites. To connect Cursor, Claude Code, or another MCP-compatible coding agent:

1. Open **Atlassian Administration** (`https://admin.atlassian.com/`) -> **Apps > Sites > `<your-site>` > Connected apps**.
2. Select **CapaLattice** and toggle ON **Expose tools to MCP-compatible apps**.

> **Known Atlassian Multi-Product MCP Note (Developer Community Thread 103670):** If you enable *"Expose tools to MCP-compatible apps"* after installing both Jira and Confluence simultaneously, Atlassian's MCP gateway may temporarily block tool listing (`"not allowed to expose its tools over the external MCP endpoint"`). **Workaround:** Install Jira first, enable the Admin Hub MCP toggle while Jira-only, and then install Confluence afterwards.

3. Add the MCP server URL below to your MCP client config (for example `.mcp.json` or `~/.cursor/mcp.json`) and complete the OAuth 2.1 consent prompt:
   ```json
   {
     "mcpServers": {
       "capalattice": {
         "url": "https://mcp.atlassian.com/forge/dfddff6d-4b86-4877-8dc2-46d45118d00d"
       }
     }
   }
   ```
4. Provide the public open-source `SKILL.md` directly to your coding agent:
   ```text
   https://raw.githubusercontent.com/rivaldigunawanyusuf/capalattice-codegeist-2026/main/apps/forge-app/skills/capa-readiness-audit/SKILL.md
   ```
5. **Copy-Paste Agent Test Prompt:**
   > Use the `capa-readiness-audit` skill via CapaLattice MCP. Call `get-active-capa-context` and `evaluate-capa-gate` for `CAPA-204`, explain why the gate is currently blocked under EU DORA Art. 9(4)(e), and call `record-ai-provenance` with a 64-char SHA-256 prompt digest of this prompt and `testsPassed: true` without sending any raw source code. Confirm that no tool allows you to close the CAPA.

### 2. Rovo Agent (`CapaLattice QA Investigator`)
On Atlassian Cloud sites with Rovo Chat enabled, invoke **CapaLattice QA Investigator** (`rovo:agent`), which executes the reusable **`capa-readiness-audit`** (`rovo:skill`) backed by 8 typed deterministic `action` modules. On Free-tier developer sites without Rovo Chat provisioned, all actions and schemas remain verifiable via `apps/forge-app/tests/actions-and-mcp.e2e.test.ts`.

### 3. Teamwork Graph Evidence Lattice
Open **CapaLattice > Evidence Lattice** inside Jira to inspect cross-product relationships across Jira CAPAs, Confluence SOP baselines, Fault-Tree nodes, and AI provenance attestations using curated Teamwork Graph queries with automatic REST/SQL fallback.

---

## Codebase Verification Map

Judges inspecting technical implementation can jump directly to the relevant source files:

| Criterion / Bonus Area | Source Files |
| :--- | :--- |
| **Pure Native Forge Manifest & Platform Limits** | [`apps/forge-app/manifest.yml`](../apps/forge-app/manifest.yml), [`scripts/verify_invariants.mjs`](../scripts/verify_invariants.mjs) |
| **7-State CAPA FSM & Policy Evaluator** | [`packages/domain-rules/src/fsm.ts`](../packages/domain-rules/src/fsm.ts), [`packages/domain-rules/src/policyEvaluator.ts`](../packages/domain-rules/src/policyEvaluator.ts), [`packages/domain-rules/rulesets/`](../packages/domain-rules/rulesets/) |
| **Anti-"Human Error" Fault-Tree DAG Validator** | [`packages/domain-rules/src/faultTree.ts`](../packages/domain-rules/src/faultTree.ts) |
| **FMEA RPN & 30/90-Day Recurrence Engine** | [`packages/domain-rules/src/fmea.ts`](../packages/domain-rules/src/fmea.ts), [`apps/forge-app/src/db/repositories.ts`](../apps/forge-app/src/db/repositories.ts) |
| **Jira Workflow Validator (Lambda + Custom UI)** | [`apps/forge-app/src/validators/capaWorkflowValidator.ts`](../apps/forge-app/src/validators/capaWorkflowValidator.ts), [`packages/ui/src/entries/validator-config/App.tsx`](../packages/ui/src/entries/validator-config/App.tsx) |
| **Confluence SOP SHA-256 Drift & Triggers** | [`packages/domain-rules/src/drift.ts`](../packages/domain-rules/src/drift.ts), [`apps/forge-app/src/services/sopDriftService.ts`](../apps/forge-app/src/services/sopDriftService.ts), [`apps/forge-app/src/triggers/confluenceSopTrigger.ts`](../apps/forge-app/src/triggers/confluenceSopTrigger.ts) |
| **SHA-256 Hash-Chained Ledger & Tamper Verifier** | [`packages/domain-rules/src/ledger.ts`](../packages/domain-rules/src/ledger.ts), [`apps/forge-app/src/services/auditPackService.ts`](../apps/forge-app/src/services/auditPackService.ts), [`packages/ui/src/components/AuditChainVerifier.tsx`](../packages/ui/src/components/AuditChainVerifier.tsx) |
| **Rovo Agent, `rovo:skill` & `rovo:mcp` + `SKILL.md`** | [`apps/forge-app/src/actions/capaActions.ts`](../apps/forge-app/src/actions/capaActions.ts), [`apps/forge-app/resources/prompts/qa-investigator.txt`](../apps/forge-app/resources/prompts/qa-investigator.txt), [`apps/forge-app/skills/capa-readiness-audit/SKILL.md`](../apps/forge-app/skills/capa-readiness-audit/SKILL.md) |
| **Teamwork Graph Client & Evidence Lattice UI** | [`apps/forge-app/src/services/teamworkGraphClient.ts`](../apps/forge-app/src/services/teamworkGraphClient.ts), [`packages/ui/src/components/EvidenceLatticeSvg.tsx`](../packages/ui/src/components/EvidenceLatticeSvg.tsx) |
| **TiDB-Safe Forge SQL Schema & Migrations** | [`apps/forge-app/src/db/schema.sql`](../apps/forge-app/src/db/schema.sql), [`apps/forge-app/src/db/migrations.ts`](../apps/forge-app/src/db/migrations.ts) |
| **1-Click Sandbox Seeder & Pre-Verified Hashes** | [`apps/forge-app/src/services/seeder.ts`](../apps/forge-app/src/services/seeder.ts), [`apps/forge-app/src/seed.json`](../apps/forge-app/src/seed.json) |
| **Automated Test Suites** | [`packages/domain-rules/tests/domain-rules.test.ts`](../packages/domain-rules/tests/domain-rules.test.ts), [`apps/forge-app/tests/`](../apps/forge-app/tests/) |

### Local Verification Commands

```bash
npm install
npm run typecheck
npm test
node scripts/verify_invariants.mjs
```

---

## Reset / Cleanup

To cleanly remove seeded sandbox records from Forge SQL anytime, open **CapaLattice > Policy Packs & Demo Sandbox > Reset Demo Data > Confirm Reset**.
