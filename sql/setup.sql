-- ============================================================================
-- Reconciliation and Exceptions Agent: Snowflake setup
-- Synthetic data and illustrative logic only. Not an accounting system of
-- record, and not accounting, audit or regulatory advice.
-- ============================================================================
-- Run top to bottom in a Snowsight SQL worksheet. No edits or find-and-replace.
--
-- Requires: ACCOUNTADMIN (to create the role and the Git API integration) and
-- SYSADMIN. Cortex AI (AI_EXTRACT, AI_CLASSIFY, AI_COMPLETE, Cortex Agents) in
-- your region or with cross-region inference enabled. Standard Edition is enough.
--
-- Creates (sql/cleanup.sql drops all of it); changes nothing that already exists:
--   role         RECON_AGENT_ROLE     least-privilege pipeline + app role
--   warehouse    RECON_AGENT_WH       XSMALL, AUTO_SUSPEND = 60
--   integration  RECON_AGENT_GIT_API  read-only access to the public example repository
--   database     RECON_AGENT          schemas RAW, RECON, APP
--   RAW    Git repository RECON_REPO, stages SEED and CONFIRMS, tables ACCOUNTS,
--          CALENDAR, FX_RATES, GL_ENTRIES, BANK_STATEMENT_LINES, GL_POSITIONS,
--          CUSTODIAN_POSITIONS, TEAMS, BREAK_HISTORY, BREAK_EVENT_SEED, function NORM_NAME
--   RECON  tables MATCH_RULES, COUNTERPARTY_ALIASES, TYPE_ROUTING, CONFIRM_FIELDS,
--          dynamic tables P1_EXACT, P2_TOLERANCE, P3_FUZZY, MATCHES, OPEN_ITEMS,
--          POSITION_RECON, CANDIDATE_BREAKS, procedures EXTRACT_CONFIRMS,
--          SYNC_BREAKS, RUN_DAILY_RECON, task DAILY_RECON_TASK (created suspended)
--   APP    tables BREAKS, BREAK_EVENTS, views, semantic view BREAKS_SV,
--          agent RECON_AGENT
-- ============================================================================

-- --------------------------------------------------------------------------
-- 0. Account-level: one least-privilege role and a read-only Git integration
-- --------------------------------------------------------------------------
USE ROLE ACCOUNTADMIN;
CREATE ROLE IF NOT EXISTS RECON_AGENT_ROLE
  COMMENT = 'Reconciliation and Exceptions Agent example: owns only objects in RECON_AGENT';
GRANT ROLE RECON_AGENT_ROLE TO ROLE SYSADMIN;
SET my_user = CURRENT_USER();
GRANT ROLE RECON_AGENT_ROLE TO USER IDENTIFIER($my_user);
GRANT DATABASE ROLE SNOWFLAKE.CORTEX_USER TO ROLE RECON_AGENT_ROLE; -- AI_EXTRACT, AI_CLASSIFY, AI_COMPLETE, Cortex Agents
GRANT EXECUTE TASK ON ACCOUNT TO ROLE RECON_AGENT_ROLE;             -- the daily recon task

CREATE API INTEGRATION IF NOT EXISTS RECON_AGENT_GIT_API
  API_PROVIDER = git_https_api
  API_ALLOWED_PREFIXES = ('https://github.com/sfc-gh-ooral/')
  ENABLED = TRUE
  COMMENT = 'Reconciliation and Exceptions Agent example: read-only access to the public repository';
GRANT USAGE ON INTEGRATION RECON_AGENT_GIT_API TO ROLE RECON_AGENT_ROLE;

-- --------------------------------------------------------------------------
-- 1. Warehouse, database, schemas (SYSADMIN), with schema-scoped grants only
-- --------------------------------------------------------------------------
USE ROLE SYSADMIN;
CREATE WAREHOUSE IF NOT EXISTS RECON_AGENT_WH
  WAREHOUSE_SIZE = XSMALL AUTO_SUSPEND = 60 AUTO_RESUME = TRUE INITIALLY_SUSPENDED = TRUE
  COMMENT = 'Reconciliation and Exceptions Agent example';
CREATE DATABASE IF NOT EXISTS RECON_AGENT COMMENT = 'Reconciliation and Exceptions Agent example (synthetic data)';
CREATE SCHEMA IF NOT EXISTS RECON_AGENT.RAW;
CREATE SCHEMA IF NOT EXISTS RECON_AGENT.RECON;
CREATE SCHEMA IF NOT EXISTS RECON_AGENT.APP;

GRANT USAGE, OPERATE ON WAREHOUSE RECON_AGENT_WH TO ROLE RECON_AGENT_ROLE;
GRANT USAGE ON DATABASE RECON_AGENT TO ROLE RECON_AGENT_ROLE;
GRANT USAGE, CREATE TABLE, CREATE VIEW, CREATE FUNCTION, CREATE STAGE, CREATE FILE FORMAT, CREATE GIT REPOSITORY
  ON SCHEMA RECON_AGENT.RAW TO ROLE RECON_AGENT_ROLE;
GRANT USAGE, CREATE TABLE, CREATE VIEW, CREATE DYNAMIC TABLE, CREATE PROCEDURE, CREATE TASK
  ON SCHEMA RECON_AGENT.RECON TO ROLE RECON_AGENT_ROLE;
GRANT USAGE, CREATE TABLE, CREATE VIEW, CREATE SEMANTIC VIEW, CREATE AGENT
  ON SCHEMA RECON_AGENT.APP TO ROLE RECON_AGENT_ROLE;

-- Everything below runs as the least-privilege role.
USE ROLE RECON_AGENT_ROLE;
USE WAREHOUSE RECON_AGENT_WH;
USE SCHEMA RECON_AGENT.RAW;

-- --------------------------------------------------------------------------
-- 2. Synthetic data from the public repository (scripts/generate_data.py,
--    fixed seed). Statement date: Monday 2026-11-02.
-- --------------------------------------------------------------------------
CREATE OR REPLACE GIT REPOSITORY RECON_REPO
  API_INTEGRATION = RECON_AGENT_GIT_API
  ORIGIN = 'https://github.com/sfc-gh-ooral/sfguide-reconciliation-exceptions-agent.git';
ALTER GIT REPOSITORY RECON_REPO FETCH;
CREATE OR REPLACE STAGE SEED COMMENT = 'Synthetic CSVs copied from the repository';
COPY FILES INTO @SEED FROM @RECON_REPO/branches/main/data/csv/;
CREATE OR REPLACE FILE FORMAT CSV_FMT TYPE = CSV PARSE_HEADER = TRUE FIELD_OPTIONALLY_ENCLOSED_BY = '"' EMPTY_FIELD_AS_NULL = TRUE;

CREATE OR REPLACE TABLE CONFIG (AS_OF_DATE DATE, WINDOW_START DATE, FIRM STRING, WRITE_OFF_LIMIT_USD NUMBER(12,2)) AS
SELECT '2026-11-02'::DATE, '2026-10-01'::DATE, 'Corriden Bank', 1000;

CREATE OR REPLACE TABLE ACCOUNTS (ACCOUNT_ID STRING, NAME STRING, CURRENCY STRING, KIND STRING);
CREATE OR REPLACE TABLE CALENDAR (BUSINESS_DATE DATE, BD_IX NUMBER);
CREATE OR REPLACE TABLE FX_RATES (CURRENCY STRING, USD_RATE NUMBER(10,4));
CREATE OR REPLACE TABLE GL_ENTRIES (ENTRY_ID STRING, ACCOUNT_ID STRING, VALUE_DATE DATE, POSTING_DATE DATE, AMOUNT NUMBER(16,2),
  CURRENCY STRING, COUNTERPARTY STRING, REFERENCE STRING, DESCRIPTION STRING, TRADE_ID STRING);
CREATE OR REPLACE TABLE BANK_STATEMENT_LINES (LINE_ID STRING, ACCOUNT_ID STRING, VALUE_DATE DATE, AMOUNT NUMBER(16,2), CURRENCY STRING,
  COUNTERPARTY_TEXT STRING, BANK_REF STRING, NARRATIVE STRING);
CREATE OR REPLACE TABLE GL_POSITIONS (ACCOUNT_ID STRING, SECURITY_ID STRING, DESCRIPTION STRING, QUANTITY NUMBER(18,0), AS_OF_DATE DATE);
CREATE OR REPLACE TABLE CUSTODIAN_POSITIONS (ACCOUNT_ID STRING, SECURITY_ID STRING, DESCRIPTION STRING, QUANTITY NUMBER(18,0), AS_OF_DATE DATE);
CREATE OR REPLACE TABLE TEAMS (TEAM_ID STRING, NAME STRING, SLA_BD NUMBER, LEAD STRING);
CREATE OR REPLACE TABLE BREAK_HISTORY (BREAK_ID STRING, RECON STRING, ACCOUNT_ID STRING, COUNTERPARTY STRING, AMOUNT_USD NUMBER(16,2),
  BREAK_TYPE STRING, TEAM_ID STRING, OPENED_DATE DATE, CLOSED_DATE DATE, RESOLUTION_CODE STRING, RESOLVED_BY STRING);
CREATE OR REPLACE TABLE BREAK_EVENT_SEED (LINE_ID STRING, EVENT_DATE DATE, ACTOR STRING, ACTION STRING, TEAM_ID STRING, NOTE STRING);

COPY INTO ACCOUNTS FROM @SEED/accounts.csv FILE_FORMAT = CSV_FMT MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE;
COPY INTO CALENDAR FROM @SEED/calendar.csv FILE_FORMAT = CSV_FMT MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE;
COPY INTO FX_RATES FROM @SEED/fx_rates.csv FILE_FORMAT = CSV_FMT MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE;
COPY INTO GL_ENTRIES FROM @SEED/gl_entries.csv FILE_FORMAT = CSV_FMT MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE;
COPY INTO BANK_STATEMENT_LINES FROM @SEED/bank_statement_lines.csv FILE_FORMAT = CSV_FMT MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE;
COPY INTO GL_POSITIONS FROM @SEED/gl_positions.csv FILE_FORMAT = CSV_FMT MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE;
COPY INTO CUSTODIAN_POSITIONS FROM @SEED/custodian_positions.csv FILE_FORMAT = CSV_FMT MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE;
COPY INTO TEAMS FROM @SEED/teams.csv FILE_FORMAT = CSV_FMT MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE;
COPY INTO BREAK_HISTORY FROM @SEED/break_history.csv FILE_FORMAT = CSV_FMT MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE;
COPY INTO BREAK_EVENT_SEED FROM @SEED/break_event_seed.csv FILE_FORMAT = CSV_FMT MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE;

-- Trade confirmation PDFs, on an encrypted internal stage that AI_EXTRACT can read.
CREATE OR REPLACE STAGE CONFIRMS ENCRYPTION = (TYPE = 'SNOWFLAKE_SSE') DIRECTORY = (ENABLE = TRUE)
  COMMENT = 'Synthetic trade confirmation PDFs';
COPY FILES INTO @CONFIRMS FROM @RECON_REPO/branches/main/data/confirms/;
ALTER STAGE CONFIRMS REFRESH;

-- The business clock: today's time of day on the statement date, so audit events line up with the data.
CREATE OR REPLACE FUNCTION BIZ_NOW() RETURNS TIMESTAMP_NTZ AS
$$ SELECT TIMESTAMP_NTZ_FROM_PARTS((SELECT AS_OF_DATE FROM RECON_AGENT.RAW.CONFIG), SYSDATE()::TIME) $$;

-- Counterparty names for matching: upper case, no punctuation, no legal suffix.
CREATE OR REPLACE FUNCTION NORM_NAME(S STRING) RETURNS STRING AS
$$ TRIM(REGEXP_REPLACE(REGEXP_REPLACE(UPPER(REGEXP_REPLACE(S, '[^A-Za-z0-9 ]', ' ')),
     '\\b(LLC|INC|LTD|CO|LP|CORP|PLC|MGT|THE)\\b', ''), ' +', ' ')) $$;

-- --------------------------------------------------------------------------
-- 3. Matching rules and reference tables
-- --------------------------------------------------------------------------
USE SCHEMA RECON_AGENT.RECON;
CREATE OR REPLACE TABLE MATCH_RULES (CURRENCY STRING, AMOUNT_TOLERANCE NUMBER(12,2), DATE_WINDOW_BD NUMBER, FUZZY_THRESHOLD NUMBER,
  UPDATED_AT TIMESTAMP_NTZ DEFAULT SYSDATE(), UPDATED_BY STRING DEFAULT CURRENT_USER());
COPY INTO MATCH_RULES (CURRENCY, AMOUNT_TOLERANCE, DATE_WINDOW_BD, FUZZY_THRESHOLD)
  FROM (SELECT $1, $2, $3, $4 FROM @RECON_AGENT.RAW.SEED/match_rules.csv)
  FILE_FORMAT = (TYPE = CSV SKIP_HEADER = 1);

-- Known alternative spellings (accepting a name-mismatch fix adds a row here).
CREATE OR REPLACE TABLE COUNTERPARTY_ALIASES (ALIAS_NORM STRING, CANONICAL_NORM STRING, ADDED_AT TIMESTAMP_NTZ DEFAULT SYSDATE(), ADDED_BY STRING);

-- Default team for each break type.
CREATE OR REPLACE TABLE TYPE_ROUTING (BREAK_TYPE STRING, TEAM_ID STRING, DESCRIPTION STRING) AS
SELECT column1, column2, column3 FROM VALUES
  ('Timing difference', 'CASH_OPS', 'Same amount and counterparty on both sides, different value dates'),
  ('FX or rounding difference', 'FX_OPS', 'Both sides present; small amount difference from conversion or rounding'),
  ('Counterparty name mismatch', 'CASH_OPS', 'Same amount and date; counterparty spelled differently on the statement'),
  ('Missing bank entry', 'CASH_OPS', 'Ledger entry with no statement line'),
  ('Missing ledger entry', 'TREASURY', 'Statement line with no ledger entry'),
  ('Settlement amount disagrees with confirm', 'SETTLEMENTS', 'Securities settlement where ledger, statement and confirm disagree'),
  ('Quantity mismatch', 'SETTLEMENTS', 'Ledger and custodian hold different quantities of a security');

-- --------------------------------------------------------------------------
-- 4. AI_EXTRACT on the confirm PDFs
-- --------------------------------------------------------------------------
CREATE OR REPLACE TABLE CONFIRM_FIELDS (FILE_NAME STRING, TRADE_ID STRING, FIELDS VARIANT, EXTRACTED_AT TIMESTAMP_NTZ DEFAULT SYSDATE());

CREATE OR REPLACE PROCEDURE EXTRACT_CONFIRMS(ONLY_FILE STRING)
RETURNS STRING LANGUAGE SQL EXECUTE AS OWNER AS
$$
BEGIN
  DELETE FROM CONFIRM_FIELDS WHERE :ONLY_FILE IS NULL OR FILE_NAME = :ONLY_FILE;
  INSERT INTO CONFIRM_FIELDS (FILE_NAME, TRADE_ID, FIELDS)
  SELECT RELATIVE_PATH, r:response:trade_id::STRING, r:response
  FROM (
    SELECT RELATIVE_PATH,
           AI_EXTRACT(file => TO_FILE('@RECON_AGENT.RAW.CONFIRMS', RELATIVE_PATH), responseFormat => {
             'trade_id': 'What is the trade ID?',
             'trade_date': 'What is the trade date (YYYY-MM-DD)?',
             'settlement_date': 'What is the settlement date (YYYY-MM-DD)?',
             'counterparty': 'Who is the counterparty?',
             'security': 'What is the security, including its ID?',
             'side': 'Is it a purchase or a sale?',
             'quantity': 'What is the quantity, as a number?',
             'gross_amount': 'What is the gross amount, as a number?',
             'commission': 'What is the commission, as a number?',
             'net_settlement_amount': 'What is the net settlement amount, as a number?',
             'currency': 'What is the settlement currency code?'}) AS r
    FROM DIRECTORY(@RECON_AGENT.RAW.CONFIRMS)
    WHERE RELATIVE_PATH ILIKE '%.pdf' AND (:ONLY_FILE IS NULL OR RELATIVE_PATH = :ONLY_FILE));
  RETURN (SELECT COUNT(*) || ' confirms extracted' FROM CONFIRM_FIELDS);
END;
$$;
CALL EXTRACT_CONFIRMS(NULL);

-- --------------------------------------------------------------------------
-- 5. Matching passes as Dynamic Tables. Each pass takes only what the passes
--    before it left unmatched, and pairs items one-to-one.
-- --------------------------------------------------------------------------
CREATE OR REPLACE DYNAMIC TABLE P1_EXACT TARGET_LAG = DOWNSTREAM WAREHOUSE = RECON_AGENT_WH
  COMMENT = 'Pass 1: same account, amount, value date and counterparty text' AS
WITH c AS (
  SELECT g.ENTRY_ID, b.LINE_ID,
         ROW_NUMBER() OVER (PARTITION BY g.ENTRY_ID ORDER BY b.LINE_ID) AS RG,
         ROW_NUMBER() OVER (PARTITION BY b.LINE_ID ORDER BY g.ENTRY_ID) AS RB
  FROM RECON_AGENT.RAW.GL_ENTRIES g
  JOIN RECON_AGENT.RAW.BANK_STATEMENT_LINES b
    ON b.ACCOUNT_ID = g.ACCOUNT_ID AND b.AMOUNT = g.AMOUNT AND b.VALUE_DATE = g.VALUE_DATE
   AND UPPER(TRIM(b.COUNTERPARTY_TEXT)) = UPPER(TRIM(g.COUNTERPARTY)))
SELECT ENTRY_ID, LINE_ID, 'EXACT' AS PASS, 0::NUMBER(16,2) AS AMOUNT_DIFF, 0 AS BD_GAP, 100 AS NAME_SIMILARITY FROM c WHERE RG = 1 AND RB = 1;

CREATE OR REPLACE DYNAMIC TABLE P2_TOLERANCE TARGET_LAG = DOWNSTREAM WAREHOUSE = RECON_AGENT_WH
  COMMENT = 'Pass 2: same counterparty text, amount and value date within MATCH_RULES tolerances' AS
WITH g AS (SELECT * FROM RECON_AGENT.RAW.GL_ENTRIES WHERE ENTRY_ID NOT IN (SELECT ENTRY_ID FROM P1_EXACT)),
     b AS (SELECT * FROM RECON_AGENT.RAW.BANK_STATEMENT_LINES WHERE LINE_ID NOT IN (SELECT LINE_ID FROM P1_EXACT)),
c AS (
  SELECT g.ENTRY_ID, b.LINE_ID, ABS(g.AMOUNT - b.AMOUNT) AS AMOUNT_DIFF, ABS(cb.BD_IX - cg.BD_IX) AS BD_GAP,
         ROW_NUMBER() OVER (PARTITION BY g.ENTRY_ID ORDER BY ABS(cb.BD_IX - cg.BD_IX), ABS(g.AMOUNT - b.AMOUNT), b.LINE_ID) AS RG,
         ROW_NUMBER() OVER (PARTITION BY b.LINE_ID ORDER BY ABS(cb.BD_IX - cg.BD_IX), ABS(g.AMOUNT - b.AMOUNT), g.ENTRY_ID) AS RB
  FROM g JOIN b ON b.ACCOUNT_ID = g.ACCOUNT_ID AND UPPER(TRIM(b.COUNTERPARTY_TEXT)) = UPPER(TRIM(g.COUNTERPARTY))
  JOIN MATCH_RULES r ON r.CURRENCY = g.CURRENCY
  JOIN RECON_AGENT.RAW.CALENDAR cg ON cg.BUSINESS_DATE = g.VALUE_DATE
  JOIN RECON_AGENT.RAW.CALENDAR cb ON cb.BUSINESS_DATE = b.VALUE_DATE
  WHERE ABS(g.AMOUNT - b.AMOUNT) <= r.AMOUNT_TOLERANCE AND ABS(cb.BD_IX - cg.BD_IX) <= r.DATE_WINDOW_BD)
SELECT ENTRY_ID, LINE_ID, 'TOLERANCE' AS PASS, AMOUNT_DIFF::NUMBER(16,2) AS AMOUNT_DIFF, BD_GAP, 100 AS NAME_SIMILARITY FROM c WHERE RG = 1 AND RB = 1;

CREATE OR REPLACE DYNAMIC TABLE P3_FUZZY TARGET_LAG = DOWNSTREAM WAREHOUSE = RECON_AGENT_WH
  COMMENT = 'Pass 3: counterparty names compared with JAROWINKLER_SIMILARITY (after aliases), within tolerances' AS
WITH g AS (SELECT * FROM RECON_AGENT.RAW.GL_ENTRIES
           WHERE ENTRY_ID NOT IN (SELECT ENTRY_ID FROM P1_EXACT) AND ENTRY_ID NOT IN (SELECT ENTRY_ID FROM P2_TOLERANCE)),
     b AS (SELECT l.*, COALESCE(a.CANONICAL_NORM, RECON_AGENT.RAW.NORM_NAME(l.COUNTERPARTY_TEXT)) AS CP_NORM
           FROM RECON_AGENT.RAW.BANK_STATEMENT_LINES l
           LEFT JOIN COUNTERPARTY_ALIASES a ON a.ALIAS_NORM = RECON_AGENT.RAW.NORM_NAME(l.COUNTERPARTY_TEXT)
           WHERE LINE_ID NOT IN (SELECT LINE_ID FROM P1_EXACT) AND LINE_ID NOT IN (SELECT LINE_ID FROM P2_TOLERANCE)),
c AS (
  SELECT g.ENTRY_ID, b.LINE_ID, ABS(g.AMOUNT - b.AMOUNT) AS AMOUNT_DIFF, ABS(cb.BD_IX - cg.BD_IX) AS BD_GAP,
         JAROWINKLER_SIMILARITY(RECON_AGENT.RAW.NORM_NAME(g.COUNTERPARTY), b.CP_NORM) AS SIM
  FROM g JOIN b ON b.ACCOUNT_ID = g.ACCOUNT_ID
  JOIN MATCH_RULES r ON r.CURRENCY = g.CURRENCY
  JOIN RECON_AGENT.RAW.CALENDAR cg ON cg.BUSINESS_DATE = g.VALUE_DATE
  JOIN RECON_AGENT.RAW.CALENDAR cb ON cb.BUSINESS_DATE = b.VALUE_DATE
  WHERE ABS(g.AMOUNT - b.AMOUNT) <= r.AMOUNT_TOLERANCE AND ABS(cb.BD_IX - cg.BD_IX) <= r.DATE_WINDOW_BD
    AND JAROWINKLER_SIMILARITY(RECON_AGENT.RAW.NORM_NAME(g.COUNTERPARTY), b.CP_NORM) >= r.FUZZY_THRESHOLD),
r AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY ENTRY_ID ORDER BY SIM DESC, BD_GAP, AMOUNT_DIFF, LINE_ID) AS RG,
                ROW_NUMBER() OVER (PARTITION BY LINE_ID ORDER BY SIM DESC, BD_GAP, AMOUNT_DIFF, ENTRY_ID) AS RB FROM c)
SELECT ENTRY_ID, LINE_ID, 'FUZZY' AS PASS, AMOUNT_DIFF::NUMBER(16,2) AS AMOUNT_DIFF, BD_GAP, SIM AS NAME_SIMILARITY FROM r WHERE RG = 1 AND RB = 1;

CREATE OR REPLACE DYNAMIC TABLE MATCHES TARGET_LAG = DOWNSTREAM WAREHOUSE = RECON_AGENT_WH
  COMMENT = 'Every matched ledger/statement pair with the pass that matched it' AS
SELECT m.*, g.ACCOUNT_ID, g.VALUE_DATE, g.AMOUNT, g.CURRENCY
FROM (SELECT * FROM P1_EXACT UNION ALL SELECT * FROM P2_TOLERANCE UNION ALL SELECT * FROM P3_FUZZY) m
JOIN RECON_AGENT.RAW.GL_ENTRIES g USING (ENTRY_ID);

CREATE OR REPLACE DYNAMIC TABLE OPEN_ITEMS TARGET_LAG = DOWNSTREAM WAREHOUSE = RECON_AGENT_WH
  COMMENT = 'Ledger entries and statement lines no pass matched' AS
SELECT 'GL' AS SIDE, ENTRY_ID AS ITEM_ID, ACCOUNT_ID, VALUE_DATE, AMOUNT, CURRENCY, COUNTERPARTY AS CPTY, REFERENCE AS REF, TRADE_ID
FROM RECON_AGENT.RAW.GL_ENTRIES WHERE ENTRY_ID NOT IN (SELECT ENTRY_ID FROM MATCHES)
UNION ALL
SELECT 'BANK', LINE_ID, ACCOUNT_ID, VALUE_DATE, AMOUNT, CURRENCY, COUNTERPARTY_TEXT, NARRATIVE, REGEXP_SUBSTR(NARRATIVE, 'T[0-9]{7}')
FROM RECON_AGENT.RAW.BANK_STATEMENT_LINES WHERE LINE_ID NOT IN (SELECT LINE_ID FROM MATCHES);

CREATE OR REPLACE DYNAMIC TABLE POSITION_RECON TARGET_LAG = DOWNSTREAM WAREHOUSE = RECON_AGENT_WH
  COMMENT = 'Ledger positions compared with custodian holdings by security' AS
SELECT COALESCE(g.ACCOUNT_ID, c.ACCOUNT_ID) AS ACCOUNT_ID, COALESCE(g.SECURITY_ID, c.SECURITY_ID) AS SECURITY_ID,
       COALESCE(g.DESCRIPTION, c.DESCRIPTION) AS DESCRIPTION, g.QUANTITY AS LEDGER_QTY, c.QUANTITY AS CUSTODIAN_QTY,
       COALESCE(c.QUANTITY, 0) - COALESCE(g.QUANTITY, 0) AS QTY_DIFF, EQUAL_NULL(g.QUANTITY, c.QUANTITY) AS MATCHED
FROM RECON_AGENT.RAW.GL_POSITIONS g FULL OUTER JOIN RECON_AGENT.RAW.CUSTODIAN_POSITIONS c
  ON c.ACCOUNT_ID = g.ACCOUNT_ID AND c.SECURITY_ID = g.SECURITY_ID;

-- Open items become breaks: a ledger entry and a statement line that nearly
-- match are paired into one break; the rest are one-sided breaks.
CREATE OR REPLACE DYNAMIC TABLE CANDIDATE_BREAKS TARGET_LAG = DOWNSTREAM WAREHOUSE = RECON_AGENT_WH
  COMMENT = 'One row per break: near-miss pairs, one-sided items and position differences' AS
WITH g AS (SELECT o.*, c.BD_IX FROM OPEN_ITEMS o JOIN RECON_AGENT.RAW.CALENDAR c ON c.BUSINESS_DATE = o.VALUE_DATE WHERE SIDE = 'GL'),
     b AS (SELECT o.*, c.BD_IX FROM OPEN_ITEMS o JOIN RECON_AGENT.RAW.CALENDAR c ON c.BUSINESS_DATE = o.VALUE_DATE WHERE SIDE = 'BANK'),
near AS (
  SELECT g.ITEM_ID AS GL_ID, b.ITEM_ID AS BANK_ID, ABS(b.BD_IX - g.BD_IX) AS GAP, ABS(g.AMOUNT - b.AMOUNT) AS DIFF,
         ROW_NUMBER() OVER (PARTITION BY g.ITEM_ID ORDER BY ABS(b.BD_IX - g.BD_IX), ABS(g.AMOUNT - b.AMOUNT), b.ITEM_ID) AS RG,
         ROW_NUMBER() OVER (PARTITION BY b.ITEM_ID ORDER BY ABS(b.BD_IX - g.BD_IX), ABS(g.AMOUNT - b.AMOUNT), g.ITEM_ID) AS RB
  FROM g JOIN b ON b.ACCOUNT_ID = g.ACCOUNT_ID AND SIGN(b.AMOUNT) = SIGN(g.AMOUNT)
  WHERE ABS(b.BD_IX - g.BD_IX) <= 3 AND ABS(g.AMOUNT - b.AMOUNT) <= GREATEST(1, 0.02 * ABS(g.AMOUNT))
    AND JAROWINKLER_SIMILARITY(RECON_AGENT.RAW.NORM_NAME(g.CPTY), RECON_AGENT.RAW.NORM_NAME(b.CPTY)) >= 75),
pairs AS (SELECT GL_ID, BANK_ID FROM near WHERE RG = 1 AND RB = 1),
cash AS (
  SELECT 'BK-' || COALESCE(p.GL_ID, g.ITEM_ID, b.ITEM_ID) || IFF(p.GL_ID IS NOT NULL, '-' || p.BANK_ID, '') AS BREAK_KEY,
         'Cash' AS RECON, COALESCE(g.ACCOUNT_ID, b.ACCOUNT_ID) AS ACCOUNT_ID, COALESCE(g.CURRENCY, b.CURRENCY) AS CURRENCY,
         g.ITEM_ID AS GL_ENTRY_ID, b.ITEM_ID AS BANK_LINE_ID, NULL::STRING AS SECURITY_ID,
         g.AMOUNT AS GL_AMOUNT, b.AMOUNT AS BANK_AMOUNT, g.VALUE_DATE AS GL_DATE, b.VALUE_DATE AS BANK_DATE,
         ABS(b.BD_IX - g.BD_IX) AS BD_GAP, g.CPTY AS GL_CPTY, b.CPTY AS BANK_CPTY,
         IFF(g.ITEM_ID IS NOT NULL AND b.ITEM_ID IS NOT NULL,
             JAROWINKLER_SIMILARITY(RECON_AGENT.RAW.NORM_NAME(g.CPTY), RECON_AGENT.RAW.NORM_NAME(b.CPTY)), NULL) AS NAME_SIMILARITY,
         IFF(g.ITEM_ID IS NOT NULL AND b.ITEM_ID IS NOT NULL,
             EDITDISTANCE(RECON_AGENT.RAW.NORM_NAME(g.CPTY), RECON_AGENT.RAW.NORM_NAME(b.CPTY)), NULL) AS NAME_EDIT_DISTANCE,
         COALESCE(g.TRADE_ID, b.TRADE_ID) AS TRADE_ID, COALESCE(g.CPTY, b.CPTY) AS COUNTERPARTY,
         LEAST(COALESCE(g.VALUE_DATE, b.VALUE_DATE), COALESCE(b.VALUE_DATE, g.VALUE_DATE)) AS ITEM_DATE,
         COALESCE(g.AMOUNT, b.AMOUNT) AS AMOUNT
  FROM pairs p
  FULL OUTER JOIN g ON g.ITEM_ID = p.GL_ID
  FULL OUTER JOIN b ON b.ITEM_ID = p.BANK_ID
  WHERE (p.GL_ID IS NOT NULL AND g.ITEM_ID IS NOT NULL AND b.ITEM_ID IS NOT NULL)
     OR (p.GL_ID IS NULL AND (g.ITEM_ID IS NULL) <> (b.ITEM_ID IS NULL))),
pos AS (
  SELECT 'BK-POS-' || SECURITY_ID, 'Positions', ACCOUNT_ID, 'USD', NULL, NULL, SECURITY_ID, LEDGER_QTY, CUSTODIAN_QTY,
         c.AS_OF_DATE, c.AS_OF_DATE, 0, NULL, NULL, NULL, NULL, NULL, DESCRIPTION, c.AS_OF_DATE, QTY_DIFF
  FROM POSITION_RECON CROSS JOIN RECON_AGENT.RAW.CONFIG c WHERE NOT MATCHED)
SELECT k.*, ROUND(ABS(k.AMOUNT) * IFF(k.RECON = 'Positions', 0, fx.USD_RATE), 2) AS AMOUNT_USD
FROM (SELECT * FROM cash UNION ALL SELECT * FROM pos) k
LEFT JOIN RECON_AGENT.RAW.FX_RATES fx ON fx.CURRENCY = k.CURRENCY;

-- --------------------------------------------------------------------------
-- 6. Break cases and their audit trail
-- --------------------------------------------------------------------------
USE SCHEMA RECON_AGENT.APP;
CREATE OR REPLACE TABLE BREAKS (
  BREAK_ID STRING, RECON STRING, ACCOUNT_ID STRING, CURRENCY STRING, GL_ENTRY_ID STRING, BANK_LINE_ID STRING, SECURITY_ID STRING,
  COUNTERPARTY STRING, TRADE_ID STRING, AMOUNT_USD NUMBER(16,2), OPENED_DATE DATE, BREAK_TYPE STRING, TEAM_ID STRING,
  STATUS STRING, RESOLUTION_CODE STRING, RESOLUTION_NOTE STRING, CLOSED_DATE DATE, UPDATED_AT TIMESTAMP_NTZ DEFAULT SYSDATE());
CREATE OR REPLACE TABLE BREAK_EVENTS (BREAK_ID STRING, EVENT_TS TIMESTAMP_NTZ, ACTOR STRING, ACTION STRING, TEAM_ID STRING, NOTE STRING);

USE SCHEMA RECON_AGENT.RECON;
-- New breaks are classified with AI_CLASSIFY and routed; breaks a pass now
-- matches are closed as AUTO_RESOLVED; a break that reappears is reopened.
CREATE OR REPLACE PROCEDURE SYNC_BREAKS()
RETURNS STRING LANGUAGE SQL EXECUTE AS OWNER AS
$$
DECLARE opened NUMBER DEFAULT 0; closed NUMBER DEFAULT 0; reopened NUMBER DEFAULT 0;
BEGIN
  LET asof DATE := (SELECT AS_OF_DATE FROM RECON_AGENT.RAW.CONFIG);
  -- Close what no longer breaks.
  INSERT INTO RECON_AGENT.APP.BREAK_EVENTS
  SELECT BREAK_ID, RECON_AGENT.RAW.BIZ_NOW(), 'Recon run', 'AUTO_RESOLVED', TEAM_ID, 'Matched by the latest matching run'
  FROM RECON_AGENT.APP.BREAKS WHERE STATUS = 'OPEN' AND BREAK_ID NOT IN (SELECT BREAK_KEY FROM CANDIDATE_BREAKS);
  UPDATE RECON_AGENT.APP.BREAKS SET STATUS = 'AUTO_RESOLVED', RESOLUTION_CODE = 'MATCHED_BY_RERUN', CLOSED_DATE = :asof, UPDATED_AT = SYSDATE()
  WHERE STATUS = 'OPEN' AND BREAK_ID NOT IN (SELECT BREAK_KEY FROM CANDIDATE_BREAKS);
  closed := SQLROWCOUNT;
  -- Reopen auto-resolved breaks that break again (for example after tightening a tolerance).
  INSERT INTO RECON_AGENT.APP.BREAK_EVENTS
  SELECT BREAK_ID, RECON_AGENT.RAW.BIZ_NOW(), 'Recon run', 'REOPENED', TEAM_ID, 'Unmatched again after the latest matching run'
  FROM RECON_AGENT.APP.BREAKS WHERE STATUS = 'AUTO_RESOLVED' AND BREAK_ID IN (SELECT BREAK_KEY FROM CANDIDATE_BREAKS);
  UPDATE RECON_AGENT.APP.BREAKS SET STATUS = 'OPEN', RESOLUTION_CODE = NULL, CLOSED_DATE = NULL, UPDATED_AT = SYSDATE()
  WHERE STATUS = 'AUTO_RESOLVED' AND BREAK_ID IN (SELECT BREAK_KEY FROM CANDIDATE_BREAKS);
  reopened := SQLROWCOUNT;
  -- Open new breaks, classified by AI_CLASSIFY from a plain description of both sides, and route them.
  INSERT INTO RECON_AGENT.APP.BREAKS (BREAK_ID, RECON, ACCOUNT_ID, CURRENCY, GL_ENTRY_ID, BANK_LINE_ID, SECURITY_ID, COUNTERPARTY,
    TRADE_ID, AMOUNT_USD, OPENED_DATE, BREAK_TYPE, TEAM_ID, STATUS)
  WITH n AS (
    SELECT k.*,
      IFF(k.RECON = 'Positions',
        'Position break on ' || k.SECURITY_ID || ' (' || k.COUNTERPARTY || '): ledger quantity ' || COALESCE(k.GL_AMOUNT::STRING, 'none')
          || ', custodian quantity ' || COALESCE(k.BANK_AMOUNT::STRING, 'none') || '.',
        'Cash break in ' || k.ACCOUNT_ID || '. Ledger entry: ' ||
          COALESCE(k.GL_AMOUNT::STRING || ' ' || k.CURRENCY || ' on ' || k.GL_DATE || ' with ' || k.GL_CPTY, 'none') ||
          '. Bank statement line: ' || COALESCE(k.BANK_AMOUNT::STRING || ' ' || k.CURRENCY || ' on ' || k.BANK_DATE || ' from "' || k.BANK_CPTY || '"', 'none') || '.' ||
          IFF(k.GL_ENTRY_ID IS NOT NULL AND k.BANK_LINE_ID IS NOT NULL,
            ' Amount difference ' || ABS(k.GL_AMOUNT - k.BANK_AMOUNT) || ', value dates ' || k.BD_GAP || ' business days apart, counterparty name similarity ' || k.NAME_SIMILARITY || ' of 100.', '') ||
          IFF(cf.FIELDS IS NOT NULL, ' This is a securities settlement for trade ' || k.TRADE_ID || '. The trade confirmation shows a net settlement amount of '
            || cf.FIELDS:net_settlement_amount::STRING || IFF(ABS(TRY_TO_NUMBER(cf.FIELDS:net_settlement_amount::STRING, 16, 2) - ABS(k.BANK_AMOUNT)) < 0.01
              AND ABS(TRY_TO_NUMBER(cf.FIELDS:net_settlement_amount::STRING, 16, 2) - ABS(k.GL_AMOUNT)) >= 0.01,
              ', which equals the bank statement line but not the ledger entry.', '.'), '')) AS TXT
    FROM CANDIDATE_BREAKS k
    LEFT JOIN CONFIRM_FIELDS cf ON cf.TRADE_ID = k.TRADE_ID
    WHERE k.BREAK_KEY NOT IN (SELECT BREAK_ID FROM RECON_AGENT.APP.BREAKS)),
  c AS (
    SELECT n.*, AI_CLASSIFY(n.TXT, [
        {'label': 'Timing difference', 'description': 'Same amount and counterparty on both sides, different value dates'},
        {'label': 'FX or rounding difference', 'description': 'Both sides present with a small amount difference from currency conversion or rounding'},
        {'label': 'Counterparty name mismatch', 'description': 'Same amount and date on both sides, counterparty spelled differently on the statement'},
        {'label': 'Missing bank entry', 'description': 'A ledger entry with no bank statement line'},
        {'label': 'Missing ledger entry', 'description': 'A bank statement line with no ledger entry'},
        {'label': 'Settlement amount disagrees with confirm', 'description': 'A securities settlement where ledger, statement and trade confirmation amounts disagree'},
        {'label': 'Quantity mismatch', 'description': 'Ledger and custodian hold different quantities of a security'}],
      {'task_description': 'Classify this reconciliation break by its most likely type'}):labels[0]::STRING AS BREAK_TYPE
    FROM n)
  SELECT c.BREAK_KEY, c.RECON, c.ACCOUNT_ID, c.CURRENCY, c.GL_ENTRY_ID, c.BANK_LINE_ID, c.SECURITY_ID, c.COUNTERPARTY, c.TRADE_ID,
         c.AMOUNT_USD, c.ITEM_DATE, c.BREAK_TYPE, r.TEAM_ID, 'OPEN'
  FROM c LEFT JOIN TYPE_ROUTING r ON r.BREAK_TYPE = c.BREAK_TYPE;
  opened := SQLROWCOUNT;
  INSERT INTO RECON_AGENT.APP.BREAK_EVENTS
  SELECT b.BREAK_ID, RECON_AGENT.RAW.BIZ_NOW(), 'Recon run', 'OPENED', b.TEAM_ID, 'Opened as ' || COALESCE(b.BREAK_TYPE, 'unclassified') || ' and routed to ' || COALESCE(t.NAME, 'no team')
  FROM RECON_AGENT.APP.BREAKS b LEFT JOIN RECON_AGENT.RAW.TEAMS t ON t.TEAM_ID = b.TEAM_ID
  WHERE b.BREAK_ID NOT IN (SELECT BREAK_ID FROM RECON_AGENT.APP.BREAK_EVENTS);
  RETURN opened || ' opened, ' || closed || ' auto-resolved, ' || reopened || ' reopened';
END;
$$;

CREATE OR REPLACE PROCEDURE RUN_DAILY_RECON()
RETURNS STRING LANGUAGE SQL EXECUTE AS OWNER AS
$$
BEGIN
  ALTER DYNAMIC TABLE RECON_AGENT.RECON.MATCHES REFRESH;
  ALTER DYNAMIC TABLE RECON_AGENT.RECON.CANDIDATE_BREAKS REFRESH;
  LET s STRING := '';
  CALL RECON_AGENT.RECON.SYNC_BREAKS() INTO :s;
  RETURN s;
END;
$$;

CREATE OR REPLACE TASK DAILY_RECON_TASK
  WAREHOUSE = RECON_AGENT_WH SCHEDULE = 'USING CRON 0 7 * * 1-5 UTC'
  COMMENT = 'Daily matching run and break sync. Created suspended; ALTER TASK ... RESUME to schedule it.'
  AS
EXECUTE IMMEDIATE $$
DECLARE s STRING;
BEGIN
  CALL RECON_AGENT.RECON.RUN_DAILY_RECON() INTO :s;
  CALL SYSTEM$SET_RETURN_VALUE(:s); -- shown in TASK_HISTORY.RETURN_VALUE
END;
$$;

-- First run.
CALL SYNC_BREAKS();

-- Story 5: the old unidentified receipt carries its real reassignment history.
UPDATE RECON_AGENT.APP.BREAKS b SET TEAM_ID = 'SETTLEMENTS', BREAK_TYPE = 'Missing ledger entry'
FROM RECON_AGENT.RAW.BREAK_EVENT_SEED s WHERE b.BANK_LINE_ID = s.LINE_ID AND b.GL_ENTRY_ID IS NULL;
DELETE FROM RECON_AGENT.APP.BREAK_EVENTS WHERE BREAK_ID IN
  (SELECT b.BREAK_ID FROM RECON_AGENT.APP.BREAKS b JOIN RECON_AGENT.RAW.BREAK_EVENT_SEED s ON s.LINE_ID = b.BANK_LINE_ID);
INSERT INTO RECON_AGENT.APP.BREAK_EVENTS
SELECT b.BREAK_ID, DATEADD('hour', 9 + ROW_NUMBER() OVER (PARTITION BY s.EVENT_DATE ORDER BY s.ACTION), s.EVENT_DATE::TIMESTAMP_NTZ),
       s.ACTOR, s.ACTION, s.TEAM_ID, s.NOTE
FROM RECON_AGENT.RAW.BREAK_EVENT_SEED s JOIN RECON_AGENT.APP.BREAKS b ON b.BANK_LINE_ID = s.LINE_ID AND b.GL_ENTRY_ID IS NULL;

-- --------------------------------------------------------------------------
-- 7. App views
-- --------------------------------------------------------------------------
USE SCHEMA RECON_AGENT.APP;
CREATE OR REPLACE VIEW BREAK_QUEUE COMMENT = 'Open breaks with age, team and SLA status on the statement date' AS
SELECT b.BREAK_ID, b.RECON, b.ACCOUNT_ID, b.CURRENCY, b.COUNTERPARTY, b.TRADE_ID, b.AMOUNT_USD, b.OPENED_DATE, b.BREAK_TYPE,
       b.TEAM_ID, t.NAME AS TEAM, t.SLA_BD, b.STATUS, b.GL_ENTRY_ID, b.BANK_LINE_ID, b.SECURITY_ID,
       ca.BD_IX - co.BD_IX AS AGE_BD, DATEDIFF('day', b.OPENED_DATE, c.AS_OF_DATE) AS AGE_DAYS,
       CASE WHEN ca.BD_IX - co.BD_IX > t.SLA_BD THEN 'Breached' WHEN ca.BD_IX - co.BD_IX = t.SLA_BD THEN 'Due today' ELSE 'Within SLA' END AS SLA_STATUS,
       COALESCE(e.N, 0) AS REASSIGNMENTS
FROM BREAKS b
CROSS JOIN RECON_AGENT.RAW.CONFIG c
LEFT JOIN (SELECT BREAK_ID, COUNT(*) AS N FROM BREAK_EVENTS WHERE ACTION = 'REASSIGNED' GROUP BY BREAK_ID) e ON e.BREAK_ID = b.BREAK_ID
LEFT JOIN RECON_AGENT.RAW.TEAMS t ON t.TEAM_ID = b.TEAM_ID
LEFT JOIN RECON_AGENT.RAW.CALENDAR co ON co.BUSINESS_DATE = b.OPENED_DATE
LEFT JOIN RECON_AGENT.RAW.CALENDAR ca ON ca.BUSINESS_DATE = c.AS_OF_DATE
WHERE b.STATUS = 'OPEN';

CREATE OR REPLACE VIEW RESOLVED_BREAKS COMMENT = 'Prior breaks with resolution codes (June to September) plus breaks closed in this example' AS
SELECT BREAK_ID, RECON, ACCOUNT_ID, COUNTERPARTY, AMOUNT_USD, BREAK_TYPE, TEAM_ID, OPENED_DATE, CLOSED_DATE, RESOLUTION_CODE, RESOLVED_BY
FROM RECON_AGENT.RAW.BREAK_HISTORY
UNION ALL
SELECT BREAK_ID, RECON, ACCOUNT_ID, COUNTERPARTY, AMOUNT_USD, BREAK_TYPE, TEAM_ID, OPENED_DATE, CLOSED_DATE, RESOLUTION_CODE,
       IFF(STATUS = 'AUTO_RESOLVED', 'Auto', 'Analyst')
FROM BREAKS WHERE STATUS <> 'OPEN';

-- --------------------------------------------------------------------------
-- 8. Semantic view and Cortex Agent for exception-queue questions
-- --------------------------------------------------------------------------
CREATE OR REPLACE SEMANTIC VIEW BREAKS_SV
  TABLES (
    BREAKS AS BREAK_QUEUE PRIMARY KEY (BREAK_ID) COMMENT = 'Open reconciliation breaks on the statement date (2026-11-02)',
    HISTORY AS RESOLVED_BREAKS PRIMARY KEY (BREAK_ID) COMMENT = 'Resolved breaks with resolution codes'
  )
  DIMENSIONS (
    BREAKS.BREAK AS BREAK_ID COMMENT = 'Break ID, for example BK-GL000123 or BK-BL002308',
    BREAKS.RECON AS RECON COMMENT = 'Cash (ledger vs bank) or Positions (ledger vs custodian)' SAMPLE_VALUES ('Cash', 'Positions'),
    BREAKS.ACCOUNT AS ACCOUNT_ID COMMENT = 'Cash or custody account',
    BREAKS.COUNTERPARTY AS COUNTERPARTY COMMENT = 'Counterparty name as booked in the ledger, or as on the statement for bank-only items',
    BREAKS.BREAK_TYPE AS BREAK_TYPE COMMENT = 'AI_CLASSIFY break type',
    BREAKS.TEAM AS TEAM COMMENT = 'Team that owns the break',
    BREAKS.SLA_STATUS AS SLA_STATUS COMMENT = 'Within SLA, Due today or Breached' SAMPLE_VALUES ('Within SLA', 'Due today', 'Breached'),
    BREAKS.OPENED_DATE AS OPENED_DATE COMMENT = 'Value date of the oldest item in the break',
    BREAKS.AGE_DAYS AS AGE_DAYS COMMENT = 'Calendar days open on 2026-11-02',
    BREAKS.AGE_BUSINESS_DAYS AS AGE_BD COMMENT = 'Business days open on 2026-11-02',
    BREAKS.REASSIGNMENTS AS REASSIGNMENTS COMMENT = 'How many times the break moved between teams',
    HISTORY.HISTORY_COUNTERPARTY AS COUNTERPARTY COMMENT = 'Counterparty of a resolved break',
    HISTORY.RESOLUTION_CODE AS RESOLUTION_CODE COMMENT = 'How the break was resolved',
    HISTORY.HISTORY_BREAK_TYPE AS BREAK_TYPE COMMENT = 'Type of a resolved break',
    HISTORY.CLOSED_DATE AS CLOSED_DATE COMMENT = 'Date the break was resolved'
  )
  METRICS (
    BREAKS.OPEN_BREAKS AS COUNT(BREAK_ID) COMMENT = 'Number of open breaks',
    BREAKS.OPEN_VALUE_USD AS SUM(AMOUNT_USD) COMMENT = 'Absolute value of open cash breaks in USD (position breaks count 0)',
    BREAKS.AVG_AGE_DAYS AS AVG(AGE_DAYS) COMMENT = 'Average age in calendar days',
    HISTORY.RESOLVED_COUNT AS COUNT(BREAK_ID) COMMENT = 'Number of resolved breaks'
  )
  COMMENT = 'Synthetic reconciliation breaks. Today is the statement date 2026-11-02.';

CREATE OR REPLACE AGENT RECON_AGENT
  COMMENT = 'Exception-queue assistant over synthetic reconciliation breaks'
  FROM SPECIFICATION $$
  models:
    orchestration: auto
  orchestration:
    budget:
      seconds: 60
      tokens: 16000
  instructions:
    response: |
      You answer reconciliation operations questions about open breaks and past resolutions. Always query the data before answering.
      Be concise: lead with the answer (counts, counterparties, break IDs, amounts), then one or two sentences of context. List at most 10 breaks.
      "Over N days old" means AGE_DAYS greater than N. Today is 2026-11-02 in this data set. The data is synthetic.
      Suggested fixes need human approval; never say a break is resolved.
    orchestration: Use the Analyst tool for every data question.
    sample_questions:
      - question: Which breaks over 10 days old involve the same counterparty?
      - question: How many breaks has each team breached SLA on, and what are they worth?
  tools:
    - tool_spec:
        type: cortex_analyst_text_to_sql
        name: Analyst
        description: Open reconciliation breaks with counterparty, type, team, age, SLA status and value, plus resolved breaks with resolution codes
  tool_resources:
    Analyst:
      semantic_view: RECON_AGENT.APP.BREAKS_SV
      execution_environment:
        type: warehouse
        warehouse: RECON_AGENT_WH
  $$;

-- --------------------------------------------------------------------------
-- 9. Quick check: passes and the five stories
-- --------------------------------------------------------------------------
SELECT 'matched pairs by pass' AS CHECK_NAME, LISTAGG(PASS || ' ' || N, ', ') WITHIN GROUP (ORDER BY PASS) AS VALUE
FROM (SELECT PASS, COUNT(*) N FROM RECON_AGENT.RECON.MATCHES GROUP BY PASS)
UNION ALL SELECT 'open breaks', COUNT(*)::STRING FROM BREAK_QUEUE
UNION ALL SELECT '(1) Brennick Ridge breaks (third spelling)', COUNT(*)::STRING FROM BREAK_QUEUE WHERE COUNTERPARTY ILIKE '%Brennick%'
UNION ALL SELECT '(2) month-end sweep timing breaks', COUNT(*)::STRING FROM BREAK_QUEUE WHERE COUNTERPARTY = 'Harrowgate Clearing Ltd'
UNION ALL SELECT '(3) FX rounding break type', MAX(BREAK_TYPE) FROM BREAK_QUEUE WHERE COUNTERPARTY = 'Quillmere Asset Partners'
UNION ALL SELECT '(4) confirm net for T7004418', MAX(FIELDS:net_settlement_amount::STRING) FROM RECON_AGENT.RECON.CONFIRM_FIELDS WHERE TRADE_ID = 'T7004418'
UNION ALL SELECT '(5) aging break reassignments', MAX(REASSIGNMENTS)::STRING FROM BREAK_QUEUE WHERE COUNTERPARTY ILIKE 'Ferrisford%';
