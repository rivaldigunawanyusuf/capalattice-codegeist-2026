# Changelog

All notable changes to CapaLattice are documented in this file.

## [1.2.0] - 2026-12-20

### Fixed
- **Multi-Space Confluence Sandbox Seeder Resilience:** Updated `createLiveConfluenceAdapter` and `seedRegulatedSandbox` to resolve user-accessible Confluence spaces first, fall back cleanly across up to 8 candidate spaces (and between user/app auth modes on HTTP 401/403/404), lock onto the first writable space for all SOP pages, and auto-suffix duplicate titles on HTTP 400 re-seeds. Verified live on multi-space Atlassian Enterprise developer sites with 0 warnings.
- **Rovo Chat Plain Operator Formatting:** Instructed `CapaLattice QA Investigator` to render comparison operators as plain ASCII/Unicode (`>=`, `<=`) rather than raw LaTeX macros such as `\ge` or `\le`.

### Added
- **Multi-Space Fallback E2E Test:** Added an automated TiDB-strict E2E test confirming seamless fallback across restricted and writable Confluence spaces with 0 warnings.

## [1.1.0] - 2026-12-20

### Added
- **Interactive SVG Fault-Tree DAG Diagram:** Added a native `@atlaskit/tokens` hierarchical SVG causal diagram inside `FaultTreeEditor` in the Jira Issue Panel (with `Graph + List` / `List Only` toggle), highlighting flagged `"human error"` leaves in dashed danger borders and systemic barriers in success borders across light and dark Atlassian themes.
- **Rovo Conversation Starters:** Added four curated `conversationStarters` to the `CapaLattice QA Investigator` `rovo:agent` module for instant guided audits inside Rovo Chat.
- **Manifest Contract Parity E2E Test:** Added an automated E2E check parsing `apps/forge-app/manifest.yml` to verify every action input key and type matches the runtime handlers.

### Fixed
- **Rovo / Atlassian MCP (`rovo:mcp`) Parameter Alignment:** Aligned all 8 action handlers with canonical `manifest.yml` input names (`capaKeyOrIssueKey` with automatic Jira issue key lookup, `toState` on `evaluate-capa-gate`, comma-separated string support for `filesTouched` on `record-ai-provenance`, numeric string coercion for `windowDays`, and defensive `context.accountId` extraction) while keeping backward-compatible aliases.
- **`SKILL.md` 1:1 Schema Sync:** Updated `apps/forge-app/skills/capa-readiness-audit/SKILL.md` parameter docs to match `manifest.yml` identically.

## [1.0.0] - 2026-12-20

### Added
- **100% Pure Native Atlassian Forge App (`nodejs26.x`, `arm64`):** Zero external servers and zero outbound user-data egress, eligible for the *Runs on Atlassian* trust program.
- **Deterministic Domain Rules Engine (`@capalattice/domain-rules`):**
  - 7-state closed-loop CAPA finite state machine with strict transition guards and 21 CFR Part 11 Segregation-of-Duties verification.
  - Fault-Tree DAG validator with 3-color DFS cycle detection, orphan checks, causal depth requirements, and anti-"human error" systemic barrier enforcement.
  - FMEA RPN (`S x O x D`) calculator, risk band classification, and rolling 30/90-day nonconformance recurrence cluster detection.
  - Confluence SOP normalization, SHA-256 baseline hashing, and drift status classification.
  - Canonical sorted-key compact JSON SHA-256 hash-chained Audit Ledger and tamper verification engine.
  - Turnkey JSON policy packs for FDA QMSR / ISO 13485:2016, IEC 62304 (SaMD/SiMD), and EU DORA Art. 9(4)(e) / ISO 27001:2022 A.8.32 / SOC 2 CC8.1.
- **Forge SQL (TiDB) Persistence Layer:** 10 UUID-keyed tables with single-statement DDL/DML separation (`executeDDL` for schema migrations) and zero `FOREIGN KEY` or `AUTO_INCREMENT` constraints.
- **Native Atlassian UI Surfaces (`@capalattice/ui`):** React 19 + Vite 6 + Tailwind CSS v4 + `@atlaskit/tokens` with automatic light/dark theme synchronization across `jira:issuePanel`, `jira:projectPage`, `jira:workflowValidator` (lambda + Custom UI config), and `confluence:contentBylineItem`.
- **Rovo Agent, Reusable Skill & Atlassian MCP (`rovo:mcp`):** `CapaLattice QA Investigator` agent, `capa-readiness-audit` skill, and 8 canonical tools synced 1:1 with `SKILL.md` for AI-coding provenance attestation with hard human-authority closure boundaries.
- **Teamwork Graph & Event-Driven Automation:** Curated Teamwork Graph query support with graceful REST/SQL fallback plus Jira, Confluence, and app lifecycle triggers.
- **1-Click Regulated Sandbox Seeder & Reset:** Idempotent seeding of 4 multi-vertical compliance scenarios (11 pre-verified hash-chained ledger entries) with optional live Jira issue and Confluence SOP creation and automatic version/SHA-256 baseline synchronization.
- **Brand Assets & Documentation:** Custom brand icon, banner, technical illustrations, Apache-2.0 license, dual-edition switcher (`judge` / `marketplace`), and automated platform invariant gatekeeper.
