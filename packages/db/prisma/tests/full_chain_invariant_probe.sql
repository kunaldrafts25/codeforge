-- Native full-chain post-migration and post-restore invariant probes.
-- All negative probes expect actual SQLSTATE / known trigger message, rollback.
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  IF current_database() NOT IN ('codeforge_full_fixture_src','codeforge_full_fixture_restored')
    OR NOT EXISTS(SELECT 1 FROM "Club" WHERE "id"='club-a') THEN
    RAISE EXCEPTION 'Not the approved synthetic full-chain rehearsal';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_trgm')
     OR NOT EXISTS(SELECT 1 FROM pg_extension WHERE extname='vector') THEN
    RAISE EXCEPTION 'Required extensions not available'; END IF;
  IF (SELECT '[1,2,3]'::vector(3) <-> '[1,2,3]'::vector(3)) <> 0 THEN
    RAISE EXCEPTION 'vector execution mismatch'; END IF;
  IF (SELECT similarity('fixture','fixture')) <> 1 THEN
    RAISE EXCEPTION 'pg_trgm execution mismatch'; END IF;

  IF (SELECT "organization" FROM "User" WHERE "id"='fixture-user-a') IS DISTINCT FROM 'fixture-club-a' OR
     EXISTS(SELECT 1 FROM "Contest" WHERE "id" LIKE 'legacy-%' AND "ownerClubId" IS NOT NULL) OR
     EXISTS(SELECT 1 FROM "Problem" WHERE "id"='legacy-problem' AND "ownerClubId" IS NOT NULL) OR
     EXISTS(SELECT 1 FROM "QuizTest" WHERE "id"='legacy-test' AND "ownerClubId" IS NOT NULL) OR
     EXISTS(SELECT 1 FROM "QuizQuestion" WHERE "id"='legacy-question' AND "ownerClubId" IS NOT NULL) OR
     NOT EXISTS(SELECT 1 FROM "ContestProblem" WHERE "contestId"='legacy-contest' AND "problemId"='legacy-problem') OR
     NOT EXISTS(SELECT 1 FROM "QuizTestItem" WHERE "testId"='legacy-test' AND "questionId"='legacy-question') OR
     NOT EXISTS(SELECT 1 FROM "ContestParticipant" WHERE "contestId"='legacy-scheduled' AND "userId"='fixture-user-b')
  THEN RAISE EXCEPTION 'Legacy ownership or references changed'; END IF;
  IF (SELECT count(*) FROM "ClubMembership") <> 2 OR
     (SELECT "status" FROM "Club" WHERE "id"='club-disabled') IS DISTINCT FROM 'DISABLED'::"ClubStatus" OR
     (SELECT "state" FROM "ClubMembership" WHERE "clubId"='club-b' AND "userId"='fixture-user-a') IS DISTINCT FROM 'INVITED'::"ClubMembershipState"
  THEN RAISE EXCEPTION 'Membership backfill/default mismatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM "QuizAttempt" WHERE "id"='legacy-attempt' AND "activeKey"='legacy-test:fixture-user-b'
                AND "deadlineAt"='2026-12-22T00:15:00Z'::TIMESTAMP) OR
     NOT EXISTS(SELECT 1 FROM "QuizResponse" WHERE "id"='legacy-response' AND
                "scoringSnapshot"->>'stemMd'='Synthetic fixture statement' AND "scoringSnapshot"->'payload'='{"correct":true}'::jsonb)
  THEN RAISE EXCEPTION 'Legacy quiz attempt migration mismatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM "ContestSettlementJob" WHERE "id"='legacy-operation' AND "state"='DEAD_LETTER' AND "request" IS NULL)
  THEN RAISE EXCEPTION 'Legacy settlement should fail closed'; END IF;
  IF (SELECT array_agg("id" ORDER BY "id") FROM "Contest" WHERE "isPublic" AND "status"<>'DRAFT' AND "ownerClubId" IS NULL)
     IS DISTINCT FROM ARRAY['legacy-scheduled']::TEXT[]
  THEN RAISE EXCEPTION 'Legacy public list privacy mismatch'; END IF;
  BEGIN
    UPDATE "Contest" SET "ownerClubId"='club-b' WHERE "id"='contest-a';
    RAISE EXCEPTION 'Accepted immutable owner change';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE "Problem" SET "ownerClubId"='club-a' WHERE "id"='legacy-problem';
    RAISE EXCEPTION 'Accepted legacy ownership backfill';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE "ClubMembership" SET "state"='ACTIVE',"revokedAt"=NULL WHERE "clubId"='club-a' AND "userId"='fixture-user-a';
    RAISE EXCEPTION 'Accepted reopening revoked membership';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM "ClubMembership" WHERE "clubId"='club-a' AND "userId"='fixture-user-a';
    RAISE EXCEPTION 'Accepted membership deletion bypass';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO "ClubMembership"("clubId","userId","role") VALUES ('club-a','fixture-user-a','REVIEWER');
    RAISE EXCEPTION 'Accepted duplicate membership';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO "ClubMembership"("clubId","userId","role") VALUES ('unknown-club','fixture-user-b','REVIEWER');
    RAISE EXCEPTION 'Accepted unknown club';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO "ClubMembership"("clubId","userId","role","state") VALUES ('club-a','fixture-user-b','REVIEWER','ACTIVE');
    RAISE EXCEPTION 'Accepted active membership without joinedAt';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO "ContestProblem"("contestId","problemId","label") VALUES ('contest-a','problem-b','Z');
    RAISE EXCEPTION 'Accepted cross-club contest assignment';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO "QuizTestItem"("testId","questionId","section","orderIndex") VALUES ('test-a','question-b','Fixture',1);
    RAISE EXCEPTION 'Accepted cross-club quiz assignment';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO "ContestProblem"("contestId","problemId","label") VALUES ('contest-a','legacy-problem','Z');
    RAISE EXCEPTION 'Accepted legacy-to-club assignment';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE "PracticeVersion" SET "package"='{"mutated":true}' WHERE "id"='version-a';
    RAISE EXCEPTION 'Unexpected mutable practice';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Create a new immutable problem version' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE "ContestManifest" SET "title"='mutated' WHERE "id"='sealed-a';
    RAISE EXCEPTION 'Unexpected mutable sealed manifest';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Approved manifest content is immutable' THEN RAISE; END IF;
  END;
  BEGIN
    DELETE FROM "ContestManifest" WHERE "id"='sealed-a';
    RAISE EXCEPTION 'Unexpected sealed manifest deletion';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Approved manifest history cannot be deleted' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO "QuizAttempt"("id","testId","userId","seed","activeKey") VALUES ('duplicate-active','legacy-test','fixture-user-b','fixture','legacy-test:fixture-user-b');
    RAISE EXCEPTION 'Accepted duplicate active quiz attempt';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  RAISE NOTICE 'PASS full native migration/restore invariant probes: extensions, legacy ownership/quiz/settlement, scope, revocation, package/manifest immutability';
END $$;
ROLLBACK;
