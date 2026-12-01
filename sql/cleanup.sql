-- ============================================================================
-- Reconciliation and Exceptions Agent: cleanup. Drops everything sql/setup.sql
-- created: the database (tables, stages, Git repository, dynamic tables,
-- procedures, the task, the semantic view and the agent), the warehouse, the
-- Git API integration and the role. Nothing else is touched. Safe to re-run.
-- ============================================================================
USE ROLE ACCOUNTADMIN;
-- Objects are owned by the example role, so drop them as that role first.
EXECUTE IMMEDIATE $$
BEGIN
  USE ROLE RECON_AGENT_ROLE;
  ALTER TASK IF EXISTS RECON_AGENT.RECON.DAILY_RECON_TASK SUSPEND;
  DROP AGENT IF EXISTS RECON_AGENT.APP.RECON_AGENT;
  DROP DATABASE IF EXISTS RECON_AGENT;
EXCEPTION WHEN OTHER THEN NULL; -- the role is already gone
END;
$$;

USE ROLE SYSADMIN;
DROP DATABASE IF EXISTS RECON_AGENT;
DROP WAREHOUSE IF EXISTS RECON_AGENT_WH;

USE ROLE ACCOUNTADMIN;
DROP INTEGRATION IF EXISTS RECON_AGENT_GIT_API;
DROP ROLE IF EXISTS RECON_AGENT_ROLE;
