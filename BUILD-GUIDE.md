# Build guide: Reconciliation and Exceptions Agent

How the pack is built, how its numbers are defined, and how to adapt it with Cortex Code (CoCo). Commands, objects, cost and limitations are in the [README](README.md).

## 1. Outcome and users

Operations teams reconcile the ledger against bank statements and the custodian every day. Most items match; the work is in the rest. This pack matches automatically in passes, turns what is left into breaks with an owner and an SLA, and gives the analyst both sides, the confirm and a suggested fix.

| User | Uses | Decision |
|---|---|---|
| Reconciliation analyst | Break detail | Accept the suggested fix, reassign, or write off with a reason |
| Team lead | Exception queue | Where SLAs are breached and which counterparties keep breaking |
| Operations manager | Overview, Matching | Whether tolerances are right and how much matching is automatic |

## 2. Architecture

```mermaid
flowchart LR
  subgraph Repo[Public repository]
    CSV[CSV files] ; PDF[Confirm PDFs]
  end
  CSV -->|Git repository + COPY| RAW[(RAW tables)]
  PDF -->|COPY FILES| ST[CONFIRMS stage]
  ST -->|AI_EXTRACT| CF[CONFIRM_FIELDS]
  RAW --> P1[P1_EXACT DT] --> P2[P2_TOLERANCE DT] --> P3[P3_FUZZY DT]
  RULES[MATCH_RULES] --> P2 & P3
  ALIAS[COUNTERPARTY_ALIASES] --> P3
  P1 & P2 & P3 --> M[MATCHES DT] --> OI[OPEN_ITEMS DT] --> CB[CANDIDATE_BREAKS DT]
  RAW --> PR[POSITION_RECON DT] --> CB
  CB -->|SYNC_BREAKS + AI_CLASSIFY| BR[(BREAKS, BREAK_EVENTS)]
  CF --> BR
  TASK[DAILY_RECON_TASK] -->|RUN_DAILY_RECON| CB
  BR --> Q[BREAK_QUEUE view] --> SV[BREAKS_SV semantic view] --> AG[RECON_AGENT]
  BR --> APP[Next.js app]
  APP -->|AI_COMPLETE| BR
```

| Capability | Where | What it does |
|---|---|---|
| Git repository, COPY FILES | `RAW.RECON_REPO` | Loads the synthetic data from this repo |
| Dynamic Tables | `RECON.P1_EXACT` … `CANDIDATE_BREAKS` | Each pass reads only what the previous passes left; the final table pairs near misses into breaks |
| JAROWINKLER_SIMILARITY, EDITDISTANCE | `P3_FUZZY`, `CANDIDATE_BREAKS`, break detail | Fuzzy counterparty matching after `NORM_NAME` (upper case, no punctuation, no legal suffix) and aliases |
| AI_EXTRACT | `EXTRACT_CONFIRMS` | Eleven fields per confirm PDF; the app's **Re-read the PDF** runs it again on one file |
| AI_CLASSIFY | `SYNC_BREAKS` | One of seven break types from a plain description of both sides; `TYPE_ROUTING` maps type to team |
| AI_COMPLETE | `lib/live-data.ts` `explainBreak` | Root cause, suggested fix, resolution code and confidence as JSON from a fact pack |
| Tasks | `DAILY_RECON_TASK` | Weekday run of `RUN_DAILY_RECON`; the app triggers it with `EXECUTE TASK` |
| Semantic View, Cortex Agents | `APP.BREAKS_SV`, `APP.RECON_AGENT` | Queue questions answered with Cortex Analyst SQL |

**Governance.** Everything runs as `RECON_AGENT_ROLE`, which owns only the pack database. The app connects with key-pair auth and `USE SECONDARY ROLES NONE`, and binds every value. Nothing is resolved without an analyst action; write-offs over `CONFIG.WRITE_OFF_LIMIT_USD` (1,000) are refused in both Sample and Live (`lib/rules.ts`).

**Method notes.** Passes are one-to-one: a pair is kept only when each side ranks the other first. Breaks pair a leftover ledger entry with a leftover statement line when the account and sign agree, value dates are within 3 business days, the amount is within the larger of 1.00 or 2%, and names score at least 75. A break that a rerun matches is closed as `AUTO_RESOLVED`; if a later rerun unmatches it, it reopens with its history.

## 3. KPIs

| KPI | Definition | Formula | Source | Screen | On the synthetic data |
|---|---|---|---|---|---|
| Match rate | Share of ledger entries and statement lines in a matched pair | `2 × COUNT(MATCHES) / (COUNT(GL_ENTRIES) + COUNT(BANK_STATEMENT_LINES))` | `RECON.MATCHES` | Overview | 4,552 of 4,621 items, 98.5% |
| Matched beyond exact | Pairs found by the tolerance and fuzzy passes | `COUNT_IF(PASS <> 'EXACT')` | `RECON.MATCHES` | Overview, Matching | 49 (29 tolerance, 20 fuzzy) at default rules |
| Open breaks and value | Open break count and the sum of their absolute USD amounts | `COUNT(*)`, `SUM(AMOUNT_USD)` with `AMOUNT_USD = ABS(amount) × USD_RATE` | `APP.BREAK_QUEUE` | Overview, Queue | 58 open breaks |
| Age | Calendar days from the oldest item in the break to the statement date | `DATEDIFF('day', OPENED_DATE, AS_OF_DATE)` | `APP.BREAK_QUEUE` | Queue, Break | Oldest 42 days (story 5) |
| SLA status | Business days open against the team SLA | `BD_IX(as of) − BD_IX(opened)` compared with `TEAMS.SLA_BD`: over is Breached, equal is Due today | `APP.BREAK_QUEUE` | Queue | Story 2 is within SLA at 1 business day |
| Name similarity | Jaro-Winkler score of the normalized names, 0 to 100 | `JAROWINKLER_SIMILARITY(NORM_NAME(gl), NORM_NAME(bank))` | `P3_FUZZY`, break detail | Matching, Break | Story 1: 86 against a threshold of 90 |
| Auto-resolved per month | History breaks closed by a rerun versus an analyst | `COUNT_IF(RESOLVED_BY = 'Auto')` by close month | `APP.RESOLVED_BREAKS` | Overview | June to September history |

Rerunning with tolerance 1.00, a one-day window and threshold 80 matches 32 tolerance and 23 fuzzy pairs and leaves 52 open breaks (stories 1, 2 and 3 clear).

## 4. Build it with CoCo

| Phase | Prompt | Done when |
|---|---|---|
| Understand | "Read `sql/setup.sql` and explain each matching pass and how a break is opened, classified and closed." | You can say which Dynamic Table each count on the Matching screen comes from |
| Deploy as-is | "Run `sql/setup.sql` in my account and check the last result against `data/README.md`." | The five stories show up and the app works in Live mode |
| Map your data | "Map my ledger, bank statement and custodian tables to `GL_ENTRIES`, `BANK_STATEMENT_LINES` and `CUSTODIAN_POSITIONS` using the worksheet below. Create views, not copies." | Setup's `RAW` tables are replaced by views on your data in a dev database |
| Tune rules | "From my break history, propose tolerances per currency and asset class and the aliases that would have cleared the most name-mismatch breaks. Show the effect before applying." | The Matching screen shows the agreed counts |
| Adapt types and routing | "Replace the seven break types and `TYPE_ROUTING` with our taxonomy and teams, and re-classify last quarter's breaks to compare with our resolution codes." | Classification agrees with your recorded codes on a sample you trust |
| Tighten governance | "Add a row access policy so each team sees only its breaks, record the signed-in user on actions, and require a second approver for write-offs." | A second role sees only its own queue |
| Validate | "Reconcile match rate, open breaks and aged balances against our current reconciliation tool for the same day." | Numbers agree or every difference is explained |

## 5. Map your data

| Pack table.column | Meaning | Your source | Notes |
|---|---|---|---|
| `GL_ENTRIES.ACCOUNT_ID`, `VALUE_DATE`, `AMOUNT`, `CURRENCY` | Ledger cash movement in account currency | | Sign convention must match the statement |
| `GL_ENTRIES.COUNTERPARTY`, `REFERENCE`, `TRADE_ID` | Booked counterparty and references | | `TRADE_ID` links to the confirm |
| `BANK_STATEMENT_LINES.ACCOUNT_ID`, `VALUE_DATE`, `AMOUNT` | Statement line (for example from MT940 or camt.053) | | |
| `BANK_STATEMENT_LINES.COUNTERPARTY_TEXT`, `NARRATIVE` | Free text as the bank prints it | | Feeds `NORM_NAME` and fuzzy matching |
| `GL_POSITIONS` / `CUSTODIAN_POSITIONS` `.SECURITY_ID`, `QUANTITY` | Holdings by security on the statement date | | Same security identifier on both sides |
| `RECON.MATCH_RULES` | Tolerances per currency | | Extend with asset class if needed |
| `RAW.TEAMS`, `RECON.TYPE_ROUTING` | Teams, SLAs and default owner per break type | | |
| `RAW.BREAK_HISTORY` | Past breaks with resolution codes | | Grounds the suggested fix and the "similar breaks" list |
| `RAW.CALENDAR` | Business days | | Use your holiday calendar |
| `RAW.CONFIG.AS_OF_DATE` | Statement date | | Replace the frozen date with the current business date |

## 6. Validate

- Run the same day through this pack and your current tool; compare matched pairs per pass and the open break list item by item.
- Check that no item appears in two pairs: `SELECT ENTRY_ID FROM MATCHES GROUP BY 1 HAVING COUNT(*) > 1` (and the same for `LINE_ID`) should return nothing.
- Review AI_CLASSIFY types on a labeled sample before trusting routing, and spot-check AI_EXTRACT fields against the PDFs.
- Test the guardrails: a write-off over the limit and a reassignment to the same team must be refused; an AI suggestion must not change anything until accepted.
