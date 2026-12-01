# Reconciliation and Exceptions Agent

Match ledger, bank and custodian records automatically, explain every break from the supporting documents, and route what remains to the right team with a suggested fix.

**[Guide](https://sfc-gh-ooral.github.io/sfguide-reconciliation-exceptions-agent/)** · **[Try it with no account](https://sfc-gh-ooral.github.io/sfguide-reconciliation-exceptions-agent/try/)**

![Overview: match rate, open breaks by age and value, and matches beyond the exact pass by day](docs/images/01-overview.jpg)

> Illustrative example on synthetic data. Not an official Snowflake product, not supported by Snowflake Support, not an accounting system of record, and not accounting, audit or regulatory advice. Suggested fixes need human approval.

## What's inside

| Screen | What it does | Snowflake capability |
|---|---|---|
| Overview | Match rate, open breaks by age and value, matches beyond exact per day, breaks by type, monthly auto vs analyst resolutions; **Run daily recon** | Dynamic Tables, AI_CLASSIFY, Tasks (`EXECUTE TASK`) |
| Matching | Exact, tolerance and fuzzy passes with counts; change tolerances and rerun | Dynamic Tables, JAROWINKLER_SIMILARITY, EDITDISTANCE |
| Break detail | Both sides, name similarity, confirm fields, AI root cause and suggested fix, audit trail, similar past breaks; accept fix, reassign, write off with reason | AI_EXTRACT (re-read the PDF), AI_COMPLETE, AI_CLASSIFY |
| Exception queue | Breaks by team and SLA with filters and sorting; ask questions such as "Which breaks over 10 days old involve the same counterparty?" | Semantic View, Cortex Agents (Cortex Analyst tool) |
| Ask | Free questions about open and resolved breaks | Cortex Agents |

## Prerequisites

- A Snowflake account (Standard Edition is enough) with Cortex AI functions and Cortex Agents in your region, or cross-region inference enabled. Tested on AWS US West in November 2026.
- ACCOUNTADMIN to run `sql/setup.sql` (it creates one role, one warehouse, one database and a read-only Git API integration).
- Node.js 20.19 or later. Tested with Next.js 16.3, React 19.2 and snowflake-sdk 3.4.

## Quick start (Sample mode, no account)

```bash
git clone https://github.com/sfc-gh-ooral/sfguide-reconciliation-exceptions-agent.git
cd sfguide-reconciliation-exceptions-agent
npm ci
npm run dev
```

Open http://localhost:3000. With no `.env.local`, the app runs on the bundled capture in `lib/mock/sample.json`; AI output is labeled **Sample AI response** and replayed after a short delay with the same steps the live call shows. Decisions you take are kept in that browser tab only.

## Live mode: deploy to your account

1. Open a Snowsight SQL worksheet as ACCOUNTADMIN, paste `sql/setup.sql`, and **Run all**. It loads the synthetic data from this repository, extracts the 46 confirm PDFs, builds the matching Dynamic Tables, opens and classifies breaks, and creates the semantic view and the agent. The last result shows the passes and the five stories.
2. Create a key pair for your user (commands in `.env.example`) and register the public key with `ALTER USER <YOUR_USER> SET RSA_PUBLIC_KEY_2 = '...'`.
3. `cp .env.example .env.local` and set `SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USERNAME` and `SNOWFLAKE_PRIVATE_KEY_PATH`. `.env.local` is git-ignored.
4. `npm run dev`, then pick **Live** in the header. The app connects as `RECON_AGENT_ROLE` with secondary roles off. A failed live call shows the error; it never falls back to sample data.

To refresh the bundled sample from your own live run: `node scripts/capture-sample.mjs http://localhost:3000` (it reruns matching for every tolerance combination and ends on the defaults), then `npm run build:example` for `docs/try/` and `npm run capture` for screenshots.

## Objects created

| Object | Name | Notes |
|---|---|---|
| Role | `RECON_AGENT_ROLE` | Owns everything below; granted `SNOWFLAKE.CORTEX_USER` and `EXECUTE TASK` |
| Warehouse | `RECON_AGENT_WH` | XSMALL, `AUTO_SUSPEND = 60` |
| API integration | `RECON_AGENT_GIT_API` | Read-only access to `https://github.com/sfc-gh-ooral/` |
| Database | `RECON_AGENT` | Schemas `RAW`, `RECON`, `APP` |
| `RAW` | Git repository `RECON_REPO`; stages `SEED`, `CONFIRMS` (SSE, directory table); 10 tables; functions `NORM_NAME`, `BIZ_NOW` | Source data and confirm PDFs |
| `RECON` | Tables `MATCH_RULES`, `COUNTERPARTY_ALIASES`, `TYPE_ROUTING`, `CONFIRM_FIELDS`; dynamic tables `P1_EXACT`, `P2_TOLERANCE`, `P3_FUZZY`, `MATCHES`, `OPEN_ITEMS`, `POSITION_RECON`, `CANDIDATE_BREAKS`; procedures `EXTRACT_CONFIRMS`, `SYNC_BREAKS`, `RUN_DAILY_RECON`; task `DAILY_RECON_TASK` (created suspended) | Matching and break sync |
| `APP` | Tables `BREAKS`, `BREAK_EVENTS`; views `BREAK_QUEUE`, `RESOLVED_BREAKS`; semantic view `BREAKS_SV`; agent `RECON_AGENT` | What the app reads and writes |

`sql/cleanup.sql` drops all of it (objects first as `RECON_AGENT_ROLE`, then the warehouse, integration and role). It is safe to re-run.

## Expected cost and time

Measured on an XSMALL warehouse in November 2026:

| Step | Time | Cost |
|---|---|---|
| `sql/setup.sql` top to bottom | about 1 min 45 s | about 0.05 warehouse credits (XSMALL), plus under 0.01 AI credits for AI_EXTRACT on 46 PDFs and AI_CLASSIFY on 58 breaks |
| Open a screen | under 1 s (Overview about 2 to 7 s on a cold warehouse) | warehouse time only |
| Explain a break (AI_COMPLETE) | 4 to 6 s | about 0.003 AI credits per call |
| Re-read a confirm PDF (AI_EXTRACT) | about 6 s | one page |
| Rerun matching (Dynamic Table refresh + sync) | about 20 to 25 s | warehouse time |
| Run daily recon (task) | about 15 to 20 s | warehouse time |
| Ask the agent | 10 to 25 s | one agent call |

Measured over our full verification session (setup, every screen, 58 explanations, 3 agent questions, 12 matching reruns): about 0.2 AI credits for AI_COMPLETE and well under 1 warehouse credit. Figures come from `ACCOUNT_USAGE` metering and AI usage history for this warehouse; prices vary by region and contract. The warehouse suspends after 60 seconds idle. Run `sql/cleanup.sql` when you are done.

## Known limitations

- Matching runs one-to-one within each pass by rank (closest date, then amount); it does not do many-to-one or netting matches.
- Tolerances apply to every currency at once in the app; `MATCH_RULES` holds one row per currency if you want different values.
- The Dynamic Tables use `TARGET_LAG = DOWNSTREAM` and refresh when the task or the app runs `RUN_DAILY_RECON`; they do not refresh on their own. The task is created suspended.
- Break types come from AI_CLASSIFY over a text description of the break, and the routing follows the type. Check the type on new data before you rely on routing.
- AI root causes and fixes are suggestions; nothing changes until an analyst accepts, reassigns or writes off. Write-offs over 1,000 USD are refused.
- Analyst actions are recorded as "Analyst" in the audit trail, not as the signed-in user, and the app does not enforce who may approve what. Add row access policies and approval roles before real use.
- In Sample mode, Matching replays a captured run for each of the 12 tolerance combinations, and other screens keep the default rules.
- The statement date is frozen at 2 November 2026 so ages and SLAs match the screenshots.

## Customize with Cortex Code

- "Map my ledger and bank statement tables to this pack's `GL_ENTRIES` and `BANK_STATEMENT_LINES`, and generate match rules from my break history. Don't change any objects until I approve the plan."
- "Add my tolerance policy per asset class and per currency to `MATCH_RULES`, and show me which breaks it would clear before applying it."
- "Classify last quarter's breaks by root cause with AI_CLASSIFY and compare the result with the resolution codes we recorded."

For the full walkthrough, see [BUILD-GUIDE.md](BUILD-GUIDE.md).

## How it works

- Ledger, statement and position data load from this repository; confirm PDFs land on an encrypted stage and AI_EXTRACT reads eleven fields from each.
- Three Dynamic Tables match exact, within tolerance, then by Jaro-Winkler name similarity; what is left is paired into breaks.
- A procedure opens new breaks, classifies them with AI_CLASSIFY, routes them by type, and closes breaks a rerun now matches.
- The app adds AI_COMPLETE root causes on demand, analyst decisions with an audit trail, and a Cortex Agent over a semantic view.

Details in [BUILD-GUIDE.md](BUILD-GUIDE.md); data and planted stories in [data/README.md](data/README.md).

## License and disclaimer

Apache 2.0 (see [LICENSE](LICENSE)). This is an illustrative example provided as-is. It is not an official Snowflake product and is not supported by Snowflake Support. All data is synthetic. Review and test before any production use.

Owner: Oz Oral · Last reviewed: November 2026
