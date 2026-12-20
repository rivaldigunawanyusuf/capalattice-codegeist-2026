# CapaLattice Installation & Administration Guide

This guide covers installing **CapaLattice** on Atlassian Cloud, self-deploying from source, attaching deterministic workflow validators, connecting external coding agents via Atlassian MCP (`rovo:mcp`), and managing sandbox data.

## Contents

- [Prerequisites](#prerequisites)
- [Option A: Install via Forge Distribution or Marketplace Link](#option-a-install-via-forge-distribution-or-marketplace-link)
- [Option B: Self-Deploy from Source](#option-b-self-deploy-from-source)
- [Post-Install Configuration](#post-install-configuration)
  - [Attach the Jira Workflow Validator](#attach-the-jira-workflow-validator)
  - [Enable Atlassian MCP & External Coding Agents](#enable-atlassian-mcp--external-coding-agents)
  - [Use the Rovo QA Investigator Agent](#use-the-rovo-qa-investigator-agent)
- [Sandbox Quickstart & Reset](#sandbox-quickstart--reset)
- [Logs, Upgrades & Uninstall](#logs-upgrades--uninstall)
- [Troubleshooting](#troubleshooting)

---

## Prerequisites

- **Atlassian Cloud site:** Jira Cloud is required. Confluence Cloud on the same site is recommended to enable live SOP SHA-256 drift detection via `avi:confluence:updated:page` triggers. Atlassian Rovo is recommended to invoke **CapaLattice QA Investigator** in Rovo Chat.
- **Jira project type:** A **Company-managed** Jira project is required to attach `jira:workflowValidator` rules to workflow transitions. (The Issue Panel, Project Page, FMEA calculator, Recurrence Radar, Audit Ledger, and Sandbox Seeder work on both Company-managed and Team-managed projects.)
- **Admin permissions:** Site or organization admin privileges are needed to install Forge apps and toggle external MCP access in Atlassian Administration.
- **For self-deployment only:**
  - Node.js `>= 22.0.0`
  - npm `>= 10`
  - Atlassian Forge CLI (`@forge/cli`) authenticated via `forge login`

---

## Option A: Install via Forge Distribution or Marketplace Link

No CLI, external server, API key, or tunnel is required. CapaLattice runs 100% natively on Atlassian Forge (`nodejs26.x`, `arm64`, isolated Forge SQL) with zero outbound user-data egress.

1. Open your **Forge Distribution / Marketplace installation link** in a browser signed in as an Atlassian Cloud site admin.
2. Select your target Atlassian Cloud site.
3. Install the app for **both Jira and Confluence** so the Jira Issue Panel, Project Page, workflow validator, and Confluence SOP Seal byline are all active.
   - **If you plan to use external Atlassian MCP (`rovo:mcp`):** See the multi-product workaround below (install Jira first, enable the Admin Hub MCP toggle while Jira-only, then install Confluence afterwards).
4. Review and approve the requested scopes. Note that `manifest.yml` declares **zero `permissions.external`** egress entries.
5. Verify installation:
   - Open any Jira project and confirm **CapaLattice** appears in the left sidebar navigation.
   - Open any Jira issue and confirm **CapaLattice CAPA Gate** is available in the issue panel menu.
   - Open any Confluence page and confirm **CapaLattice SOP Seal** appears in the content byline.

---

## Option B: Self-Deploy from Source

Deploy your own isolated instance of CapaLattice to any Atlassian Cloud site.

### 1. Clone, Build & Verify Locally

```bash
git clone https://github.com/rivaldigunawanyusuf/capalattice-codegeist-2026.git
cd capalattice-codegeist-2026

npm install
npm run build
npm run typecheck
npm test
node scripts/verify_invariants.mjs
```

### 2. Authenticate Forge CLI

```bash
npm install -g @forge/cli
forge login
forge whoami
```

### 3. Register, Lint & Deploy to Production

```bash
cd apps/forge-app
forge register "CapaLattice"
forge lint
forge deploy -e production
```

### 4. Install on Jira & Confluence

```bash
forge install -e production --site <your-site>.atlassian.net --product jira
forge install -e production --site <your-site>.atlassian.net --product confluence
```

### 5. Dual-Edition Configuration (Optional)

If you maintain separate unlisted sharing and Marketplace-licensed app registrations from this single codebase, copy `.env.deploy.local.example` to `.env.deploy.local` (gitignored) and populate `ATLASSIAN_SITE`, `JUDGE_APP_ID`, and `MARKETPLACE_APP_ID`, then toggle between editions cleanly:

```bash
node scripts/switch_edition.mjs --edition=judge        # Unlisted sharing edition (licensing.enabled: false)
node scripts/switch_edition.mjs --edition=marketplace  # Marketplace edition (licensing.enabled: true)
node scripts/switch_edition.mjs --check                # Print the currently active edition
```

Run `node scripts/verify_invariants.mjs` after switching editions to confirm all 35 platform invariants pass.

---

## Post-Install Configuration

### Attach the Jira Workflow Validator

1. Open a **Company-managed** Jira project and go to **Project settings > Workflows**.
2. Click **Edit** on the active workflow and select the target transition (for example, moving a CAPA issue into `Root Cause Analysis`, `Action Plan`, or `Closed`).
3. Open **Validators > Add validator**.
4. Select **CapaLattice CAPA Gate Validator**.
5. Configure the rule in the native Custom UI dialog:
   - **Policy Pack:** FDA QMSR / ISO 13485:2016, IEC 62304 (SaMD/SiMD), or EU DORA / ISO 27001 / SOC 2.
   - **Target FSM State:** The regulated lifecycle state enforced by this transition.
   - **RPN Threshold:** Maximum allowed unmitigated FMEA Risk Priority Number.
   - **Anti-"Human Error" Gate:** Toggle deterministic rejection of superficial operator-blame root causes.
6. Save the validator rule and click **Publish** on the workflow.

### Enable Atlassian MCP & External Coding Agents

External MCP exposure is disabled by default on Atlassian Cloud sites. To connect Cursor, Claude Code, VS Code Copilot, or any MCP-compatible client:

1. Open **Atlassian Administration** (`https://admin.atlassian.com/`).
2. Navigate to **Apps > Sites > `<your-site>` > Connected apps**.
3. Select **CapaLattice** and enable **Expose tools to MCP-compatible apps**.

> **Known Atlassian Multi-Product MCP Note (Developer Community Thread 103670):** If you enable *"Expose tools to MCP-compatible apps"* after installing both Jira and Confluence simultaneously, Atlassian's MCP gateway may temporarily block tool listing (`"not allowed to expose its tools over the external MCP endpoint"`). **Workaround:** Install Jira first, enable the Admin Hub MCP toggle while Jira-only, and then install Confluence afterwards.

4. Copy your app's MCP endpoint:

```text
https://mcp.atlassian.com/forge/<APP_UUID>
```

5. Add the server configuration to your coding agent client and complete the OAuth 2.1 consent prompt when prompted:

**Claude Code (`.mcp.json`):**

```json
{
  "mcpServers": {
    "capalattice": {
      "url": "https://mcp.atlassian.com/forge/<APP_UUID>"
    }
  }
}
```

**Cursor (`~/.cursor/mcp.json`):**

```json
{
  "mcpServers": {
    "capalattice": {
      "url": "https://mcp.atlassian.com/forge/<APP_UUID>"
    }
  }
}
```

**VS Code (`mcp.json`):**

```json
{
  "servers": {
    "capalattice": {
      "type": "http",
      "url": "https://mcp.atlassian.com/forge/<APP_UUID>"
    }
  }
}
```

6. Provide the open-source skill file so the agent follows the mandatory pre-flight safety, drift, and provenance workflow:

```text
https://raw.githubusercontent.com/rivaldigunawanyusuf/capalattice-codegeist-2026/main/apps/forge-app/skills/capa-readiness-audit/SKILL.md
```

Local copy in this repository: [`apps/forge-app/skills/capa-readiness-audit/SKILL.md`](../apps/forge-app/skills/capa-readiness-audit/SKILL.md).

> **Security boundary:** `record-ai-provenance` persists only a 64-character lowercase hex `promptDigestSha256`, model identifier, touched file list, and automated test outcome. Raw source code, secrets, and full prompts are never stored. No MCP tool can close a CAPA or bypass 21 CFR Part 11 Segregation of Duties.

### Use the Rovo QA Investigator Agent

On Atlassian Cloud sites with Rovo enabled, the **CapaLattice QA Investigator** (`rovo:agent`) and reusable **`capa-readiness-audit`** (`rovo:skill`) are available automatically after installation. It ships with 4 built-in conversation starters:

- *"Audit CAPA-101 release readiness"*
- *"Check recurring defect clusters in the last 30 days"*
- *"Validate Fault-Tree RCA for CAPA-101"*
- *"Draft Evidence Packet for CAPA-102"*

Every verdict returned by the agent delegates to deterministic `@capalattice/domain-rules` actions rather than free-form LLM guesses, with plain ASCII/Unicode comparison operators (`>=`, `<=`).

---

## Sandbox Quickstart & Reset

1. Open any Jira project and click **CapaLattice** in the left sidebar.
2. On the welcome card, optionally check **Also create live Jira issues & Confluence SOP sample pages**.
3. Click **Seed Regulated Sandbox** to populate 4 multi-vertical compliance scenarios (`CAPA-101`, `CAPA-102`, `NC-CLUSTER-09`, `CAPA-204`) and 11 pre-verified SHA-256 hash-chained Audit Ledger entries inside Forge SQL.
4. To verify cryptographic integrity, open **Audit Ledger & Tamper Verifier**, click **Load CAPA-101 Packet**, run **Verify Hash Chain**, then click **Test Tamper Detection** to confirm immediate mismatch detection at the exact mutated sequence index.
5. To remove seeded sample records anytime, open **Policy Packs & Demo Sandbox > Reset Demo Data > Confirm Reset**.

---

## Logs, Upgrades & Uninstall

Inspect live production logs (for self-deployed instances):

```bash
cd apps/forge-app
forge logs -e production
```

Upgrade an installed site to a newer deployed version:

```bash
cd apps/forge-app
forge deploy -e production
forge install --upgrade -e production --site <your-site>.atlassian.net --product jira
forge install --upgrade -e production --site <your-site>.atlassian.net --product confluence
```

Uninstall cleanly from a site:

```bash
cd apps/forge-app
forge uninstall -e production --site <your-site>.atlassian.net --product jira
forge uninstall -e production --site <your-site>.atlassian.net --product confluence
```

---

## Troubleshooting

| Symptom | Cause | Resolution |
| :--- | :--- | :--- |
| Cannot find **Add validator** in Jira workflows | Project is **Team-managed** instead of **Company-managed** | Use a Company-managed Jira project for `jira:workflowValidator` configuration. All other CapaLattice surfaces work in both project types. |
| Live Confluence SOP pages were not created during seeding | Confluence is not installed or no accessible Confluence space exists | Install CapaLattice on the `confluence` product and ensure the active user can create pages in at least one Confluence space, then re-run seeding. |
| External MCP client fails to connect or list tools | External MCP exposure defaults to OFF per site | Enable **Expose tools to MCP-compatible apps** under **Atlassian Administration > Apps > Sites > `<your-site>` > Connected apps > CapaLattice**. |
| MCP gateway returns `"not allowed to expose its tools over the external MCP endpoint"` | Known Atlassian multi-product MCP bug (Developer Community Thread 103670) | Uninstall/install Jira first, enable the Admin Hub MCP toggle while Jira-only, and then install Confluence afterwards. |
| `CapaLattice QA Investigator` does not appear in Rovo Chat | Site plan does not include Rovo Chat entitlement | Activate Rovo on the site to use Rovo Chat. Deterministic Forge actions and `rovo:mcp` remain independently testable. |
| `forge deploy` reports edition mismatch | `manifest.yml` licensing flag does not match target App ID | Run `node scripts/switch_edition.mjs --check` and switch with `--edition=judge` or `--edition=marketplace` before deploying. |
