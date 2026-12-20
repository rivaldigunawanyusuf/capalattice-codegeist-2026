<p align="center">
  <img src="assets/brand/capalattice-banner.png" alt="CapaLattice Banner" width="100%" />
</p>

# CapaLattice

**Closed-loop CAPA, FMEA risk escalation, Confluence SOP drift detection, and AI-coding provenance built natively on Atlassian Forge.**

[Installation Guide](docs/INSTALLATION.md) | [Quickstart Sandbox](#quickstart-regulated-sandbox) | [Atlassian MCP & SKILL.md](#ai-coding-agent-integration-rovomcp--skillmd) | [Raw SKILL.md](https://raw.githubusercontent.com/rivaldigunawanyusuf/capalattice-codegeist-2026/main/apps/forge-app/skills/capa-readiness-audit/SKILL.md) | [Architecture](#architecture) | [Local Development](#local-development) | [Changelog](CHANGELOG.md) | [Apache-2.0 License](LICENSE)

> [!NOTE]
> **Atlassian Codegeist 2026 Judges:** [**1-Click Install on Atlassian Cloud (Jira & Confluence)**](https://developer.atlassian.com/console/install/dfddff6d-4b86-4877-8dc2-46d45118d00d?signature=AYABeAgg31NkjfMM13vOQ5uG06wAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBu1XMj9zFmNsGbmWfRZ1p6gAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOfJcZi%2Bz2e6%2BHMNagIBEIA7VagZHtr6shSoe7BdRiBj3k89%2B3G0SbvOhUOBKBAoL7WBA4jhpPXNaVVXWcbeaPdBnrgfJ1NCWZEHMK8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGMipoGQy4Yj9eUmhBou8%2FyAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMW3nCaRiB602lB%2FXtAgEQgDujvJIg%2Bs%2FcGzpPM3yBfIgSQ9VV8axJo9bljEMNP2k01AVsdwvs6wzSD%2BqEp6SKWQ8D5%2FEMngAvuxFFWAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAaoDYjUUApsc2GHuoKnmMdIAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxoGyj2k3h49UTnOJ4CARCAO0gnd7eZ6xQBdtOg6nujJnqfRPRYTdnB12hScwySJiM%2BPnDxLRqC3kp6vgHLvakwIZ9TfmlnD0CeDOGOAgAAAAAMAAAQAAAAAAAAAAAAAAAAAEmDrybrtAr0KA0%2BmctIvfP%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJFTUNmCAj%2FX5FiX%2BV3QfgYaVdCBlh%2FectZ0dMkS72I8VT4Yt7B8n%2BT3evo58Y0985zNjcnwjkbhckFu5x%2F%2F27aZhc%3D&product=jira&product=confluence) | Start with the [**3-Minute Judge Testing Guide**](docs/CODEGEIST_2026_JUDGES.md) (unlisted Judge Edition, *Runs on Atlassian* eligible), live **Atlassian MCP** endpoint (`https://mcp.atlassian.com/forge/dfddff6d-4b86-4877-8dc2-46d45118d00d`), raw [`SKILL.md`](https://raw.githubusercontent.com/rivaldigunawanyusuf/capalattice-codegeist-2026/main/apps/forge-app/skills/capa-readiness-audit/SKILL.md), and codebase verification map.

- **Version:** `1.2.0`
- **Runtime:** Pure Native Atlassian Forge (`nodejs26.x`, `arm64`, isolated Forge SQL)
- **Data Residency & Egress:** Zero external servers, zero outbound user-data egress (*Runs on Atlassian* eligible)
- **Standards Supported:** FDA QMSR (21 CFR Part 820 / ISO 13485:2016), IEC 62304 (SaMD/SiMD), EU DORA Art. 9(4)(e), ISO/IEC 27001:2022 A.8.32, SOC 2 CC8.1, 21 CFR Part 11

---

## Overview

Modern regulated engineering teams face two converging pressures: quality regulations increasingly inspect end-to-end traceability across complaints, risk files, CAPAs, and SOPs, while AI coding agents author a growing share of production pull requests. Disconnected eQMS tools leave Jira teams switching between systems or relying on shallow text closures.

**CapaLattice** embeds deterministic, audit-ready governance directly inside **Jira**, **Confluence**, **Atlassian Rovo**, and external coding agents through **Atlassian MCP (`rovo:mcp`)** and an open-source **`SKILL.md`**.

<p align="center">
  <img src="assets/illustrations/evidence-lattice-hero.png" alt="Evidence Lattice connecting Jira issues, Fault-Tree DAGs, Confluence SOP seals, and SHA-256 audit ledger" width="76%" />
</p>

### Core Capabilities

1. **7-State CAPA FSM & Workflow Validator (`jira:workflowValidator`)**
   Enforces deterministic lifecycle gating across Jira transitions (`INITIATED` through `CLOSED`) with a native lambda validator and Custom UI configuration dialog. Blocks invalid transitions with exact regulatory clause citations and actionable remediation steps.
2. **Anti-"Human Error" Fault-Tree DAG Validator**
   Includes a native `@atlaskit/tokens` **Interactive SVG Fault-Tree DAG Diagram** (`Graph + List` toggle inside the Jira Issue Panel, synced across light and dark Atlassian themes) that validates root-cause trees for cycles (3-color DFS), orphan links, minimum causal depth, and systemic barrier categories (`DESIGN`, `PROCESS`, `TOOLING`, `TEST_GAP`, `SOP_GAP`). Rejects superficial operator-blame conclusions such as `"human error"` or `"retrain operator"`.
3. **FMEA RPN (`S x O x D`) & Rolling 30/90-Day Recurrence Radar**
   Persists Initial and Residual FMEA assessments inside Forge SQL (TiDB) and aggregates rolling 30-day and 90-day nonconformance clusters. Recurring failure patterns trigger automated escalation banners with 1-click CAPA promotion.
4. **Confluence SOP SHA-256 Drift & Teamwork Graph Evidence Lattice**
   Monitors linked Confluence SOP pages via `avi:confluence:updated:page` triggers, detects SHA-256 content deltas against pinned baselines, flips linked CAPAs to `DRIFT DETECTED`, and maps cross-product evidence using curated Teamwork Graph queries with automatic REST/SQL fallback.
5. **Append-Only SHA-256 Hash-Chained Audit Ledger**
   Records every state transition, FMEA score update, SOP re-baseline, recurrence escalation, and AI attestation in a canonical sorted-key compact JSON hash chain inside Forge SQL. Export canonical Evidence Packets and verify them in-browser with the built-in Web Crypto SHA-256 tamper verifier.
6. **Rovo Agent, Reusable Skill & Atlassian MCP (`rovo:mcp`)**
   Exposes 8 canonical tools synced 1:1 across `manifest.yml`, `rovo:skill`, `rovo:mcp`, and `SKILL.md`. External coding agents check active safety boundaries before editing code and log cryptographic provenance back to Jira, while hard authority boundaries forbid AI self-approval or CAPA closure.

---

## Architecture

- **Pure Native Forge App (`apps/forge-app/`):** Runs on Atlassian Forge `nodejs26.x` (`arm64`) with zero `permissions.external` entries and isolated per-install Forge SQL (10 TiDB-safe tables, UUID primary keys, single-statement execution).
- **Deterministic Rules Engine (`packages/domain-rules/`):** Pure browser-safe TypeScript library shared by Forge backend handlers, workflow validators, and Custom UI components. Zero LLM involvement in compliance pass/fail verdicts.
- **Native Custom UI (`packages/ui/`):** React 19, TypeScript, Vite 6, Tailwind CSS v4, and `@atlaskit/tokens` with automatic Jira/Confluence light and dark theme synchronization via `view.theme.enable()`.
- **UI Modules:**
  - `jira:issuePanel`: **CapaLattice CAPA Gate** (7-state stepper, blocking violations, Fault-Tree DAG editor, FMEA calculator, SOP seals, AI provenance trace)
  - `jira:projectPage`: **CapaLattice** (Evidence Lattice SVG, Active CAPA Portfolio, Recurrence & FMEA tables, Audit Ledger & Tamper Verifier, Policy Packs & Demo Sandbox)
  - `jira:workflowValidator`: **CapaLattice CAPA Gate Validator** (deterministic lambda + Custom UI rule configurator)
  - `confluence:contentBylineItem`: **CapaLattice SOP Seal** (live SHA-256 sync/drift status and linked CAPA impact table)

---

## AI Coding Agent Integration (`rovo:mcp` + `SKILL.md`)

<p align="center">
  <img src="assets/illustrations/ai-provenance-shield.png" alt="Cryptographic AI-coding provenance shield bridging coding agents and immutable audit ledger" width="76%" />
</p>

CapaLattice ships an open-source skill at [`apps/forge-app/skills/capa-readiness-audit/SKILL.md`](apps/forge-app/skills/capa-readiness-audit/SKILL.md) compatible with **Atlassian Rovo Studio (`rovo:skill`)** and external MCP clients (Cursor, Claude Code, VS Code Copilot) connected to:

```text
https://mcp.atlassian.com/forge/<APP_ID>
```

Only the 64-character lowercase hex `promptDigestSha256`, model identifier, touched file list, and automated test outcome are persisted. Raw proprietary source code, secrets, and full prompts are never stored, and `submitterAccountId` is always derived server-side from Forge `context.accountId`.

### Enabling External MCP on Atlassian Cloud
1. Open **Atlassian Administration** (`https://admin.atlassian.com/`), navigate to **Apps > Sites > `<your-site>` > Connected apps**.
2. Select **CapaLattice** and enable **Expose tools to MCP-compatible apps**.
3. Configure your MCP client with `https://mcp.atlassian.com/forge/<APP_ID>` and complete the OAuth 2.1 consent flow.

> **Known Atlassian Multi-Product MCP Note (Developer Community Thread 103670):** If you enable *"Expose tools to MCP-compatible apps"* after installing both Jira and Confluence simultaneously, Atlassian's MCP gateway may temporarily block tool listing (`"not allowed to expose its tools over the external MCP endpoint"`). **Workaround:** Install Jira first, enable the Admin Hub MCP toggle while Jira-only, and then install Confluence afterwards.

### Exposed Tools (Synced 1:1 with `SKILL.md`)

| Tool Key | Method | Purpose |
| :--- | :---: | :--- |
| `get-active-capa-context` | `GET` | Fetch linked CAPAs, FMEA RPN, safety class, and SOP baselines |
| `evaluate-capa-gate` | `GET` | Execute deterministic 7-state FSM and policy pack validator |
| `validate-fault-tree-rca` | `GET` | Validate DAG cycles, orphans, causal depth, and anti-"human error" rules |
| `check-recurrence-clusters` | `GET` | Scan rolling 30/90-day nonconformance clusters in Forge SQL |
| `verify-sop-drift` | `GET` | Check Confluence SOP SHA-256 baseline vs. latest hashes |
| `verify-audit-ledger-chain` | `GET` | Recompute and verify the full SHA-256 Audit Ledger hash chain |
| `record-ai-provenance` | `CREATE` | Record AI model, prompt SHA-256 digest, and test result |
| `draft-audit-packet` | `GET` | Compile canonical 21 CFR Part 11-aligned Evidence Packet JSON |

---

## Installation

CapaLattice runs 100% natively on Atlassian Forge (`nodejs26.x`, `arm64`, isolated Forge SQL) with zero external servers and zero outbound user-data egress.

- **Install via Forge / Marketplace link (no CLI):** Open your distribution link, choose your Atlassian Cloud site, install for **both Jira and Confluence**, and approve the zero-egress permissions.
- **Self-deploy from source:** Clone this repository, run `npm install && npm run build && npm test`, then run `forge register`, `forge deploy -e production`, and `forge install` inside `apps/forge-app/`.

See the full [**Installation & Administration Guide (`docs/INSTALLATION.md`)**](docs/INSTALLATION.md) for step-by-step workflow validator setup, Atlassian MCP client configs (Claude Code, Cursor, VS Code), Rovo Agent usage, upgrades, uninstall, and troubleshooting.

---

## Quickstart Regulated Sandbox

1. Install **CapaLattice** on an Atlassian Cloud site (Jira required; Confluence recommended for live SOP drift tracking).
2. Open any Jira project, click **CapaLattice** in the left sidebar, and click **Seed Regulated Sandbox**.
   - **Optional:** Check *Also create live Jira issues & Confluence SOP sample pages* to provision real linked issues and SOP pages in your active project and Confluence space. On multi-space Enterprise sites, the seeder automatically resolves and locks onto the first writable Confluence space.
   - **Rovo Chat:** On sites with Rovo enabled, open **CapaLattice QA Investigator** and click any of the 4 built-in conversation starters (for example, *"Audit CAPA-101 release readiness"*).
3. Explore four pre-verified multi-vertical scenarios:
   - `CAPA-101` (**Blocked**, FDA QMSR / ISO 13485): Demonstrates superficial `"human error"` RCA, shallow Fault-Tree depth, SOP SHA-256 drift, and Part 11 Segregation-of-Duties blocking.
   - `CAPA-102` (**Ready to Close**, IEC 62304 Class B): Depth-3 systemic tree, residual RPN reduced `280 -> 56`, AI provenance attested, VoE window elapsed.
   - `NC-CLUSTER-09` (**Escalate**, rolling 30d cluster): Four BLE pairing drops in 22 days ready for 1-click promotion to a formal CAPA.
   - `CAPA-204` (**Blocked**, EU DORA / ISO 27001 / SOC 2): Flags missing AI-coding provenance attestation.
4. Open **Audit Ledger & Tamper Verifier**, click **Load CAPA-101 Packet**, run **Verify Hash Chain**, then click **Test Tamper Detection** to confirm immediate detection at the exact mutated sequence index.
5. Click **Reset Demo Data** anytime to cleanly remove sandbox records.

---

## Local Development

### Prerequisites
- Node.js `>= 22.0.0`
- npm `>= 10`
- Atlassian Forge CLI (`@forge/cli`) for linting, deploying, and installing

### Commands

```bash
npm install
npm run build             # Builds domain-rules, 4 Custom UI Vite bundles, and forge-app
npm run typecheck         # Strict TypeScript check across all 3 workspaces
npm test                  # Runs domain-rules unit tests and TiDB-strict Forge E2E tests
node scripts/verify_invariants.mjs
```

### Dual-Edition Configuration
Copy `.env.deploy.local.example` to `.env.deploy.local` (gitignored) and populate `ATLASSIAN_SITE`, `JUDGE_APP_ID`, and `MARKETPLACE_APP_ID`:

```bash
node scripts/switch_edition.mjs --edition=judge        # Unlisted sharing edition (licensing.enabled: false)
node scripts/switch_edition.mjs --edition=marketplace  # Marketplace edition (licensing.enabled: true)
node scripts/switch_edition.mjs --check                # Print active edition
```

---

## Project Structure

```text
.
├── apps/forge-app/          # Native Forge manifest, SQL TiDB layer, triggers, validator, Rovo & MCP
│   ├── resources/           # Vector icon and Rovo investigator system prompt
│   ├── skills/              # Open-source SKILL.md (capa-readiness-audit)
│   ├── src/                 # Actions, DB migrations/repositories, resolvers, services, triggers, validator
│   └── tests/               # TiDB-strict SQL mock and end-to-end compliance tests
├── assets/                  # Product brand icons, banner, and technical illustrations
├── docs/                    # Installation, administration, and configuration guides
│   └── INSTALLATION.md      # Full install, workflow validator, MCP, and troubleshooting guide
├── packages/domain-rules/   # Pure browser-safe TS deterministic rules engine and JSON policy packs
├── packages/ui/             # Shared React 19 + ADS tokens Custom UI for all 4 Forge surfaces
└── scripts/                 # Edition switcher and automated platform invariant verifier
```

---

## License

Licensed under the [Apache License 2.0](LICENSE).
