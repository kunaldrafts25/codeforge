-- Insert between phase3 prevent-delete migration and durable settlement migration.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'codeforge_full_fixture_src'
     OR EXISTS (SELECT 1 FROM "ContestSettlementJob")
     OR NOT EXISTS (SELECT 1 FROM "Contest" WHERE "id"='legacy-contest') THEN
    RAISE EXCEPTION 'Use the exact isolated full-chain synthetic fixture';
  END IF;
END $$;
INSERT INTO "ContestSettlementJob"("id","contestId","operationId","type","state")
VALUES ('legacy-operation','legacy-contest','fixture-operation-key','FINALIZE','QUEUED');
COMMIT;
