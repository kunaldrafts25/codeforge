-- Native migration contract on a minimal, synthetic stand-in schema only.
-- Invocation: psql -X -v ON_ERROR_STOP=1 ... -f packages/db/prisma/tests/club_authority_foundation.sql
-- Use a NEW disposable PostgreSQL database named codeforge_club_fixture.
-- No actual CodeForge application tables, user accounts, or production data.
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'codeforge_club_fixture' OR to_regclass('public."User"') IS NOT NULL OR
     to_regclass('public."Contest"') IS NOT NULL OR to_regclass('public."Club"') IS NOT NULL THEN
    RAISE EXCEPTION 'Use a newly created isolated codeforge_club_fixture database only';
  END IF;
END;
$$;
CREATE TABLE "User" ("id" TEXT PRIMARY KEY, "organization" TEXT);
CREATE TABLE "Contest" ("id" TEXT PRIMARY KEY, "isPublic" BOOLEAN NOT NULL DEFAULT true, "status" TEXT NOT NULL DEFAULT 'DRAFT');
CREATE TABLE "Problem" ("id" TEXT PRIMARY KEY);
CREATE TABLE "QuizTest" ("id" TEXT PRIMARY KEY);
CREATE TABLE "QuizQuestion" ("id" TEXT PRIMARY KEY);
CREATE TABLE "ContestProblem" ("contestId" TEXT REFERENCES "Contest"("id"), "problemId" TEXT REFERENCES "Problem"("id"), PRIMARY KEY("contestId","problemId"));
CREATE TABLE "QuizTestItem" ("testId" TEXT REFERENCES "QuizTest"("id"), "questionId" TEXT REFERENCES "QuizQuestion"("id"), PRIMARY KEY("testId","questionId"));

INSERT INTO "User" VALUES ('fixture-user-a','fixture-a'),('fixture-user-b','fixture-a');
INSERT INTO "Contest"("id","status") VALUES ('legacy-contest','DRAFT'),('legacy-scheduled','SCHEDULED'),('legacy-private','SCHEDULED');
UPDATE "Contest" SET "isPublic"=false WHERE "id"='legacy-private';
INSERT INTO "Problem" VALUES ('legacy-problem');
INSERT INTO "QuizTest" VALUES ('legacy-test');
INSERT INTO "QuizQuestion" VALUES ('legacy-question');
INSERT INTO "ContestProblem" VALUES ('legacy-contest','legacy-problem');
INSERT INTO "QuizTestItem" VALUES ('legacy-test','legacy-question');

\ir ../migrations/20261016000300_club_authority_foundation/migration.sql

DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM "Club") OR EXISTS(SELECT 1 FROM "ClubMembership") OR
     EXISTS(SELECT 1 FROM "Contest" WHERE "ownerClubId" IS NOT NULL) OR
     EXISTS(SELECT 1 FROM "Problem" WHERE "ownerClubId" IS NOT NULL) OR
     EXISTS(SELECT 1 FROM "QuizTest" WHERE "ownerClubId" IS NOT NULL) OR
     EXISTS(SELECT 1 FROM "QuizQuestion" WHERE "ownerClubId" IS NOT NULL) THEN
    RAISE EXCEPTION 'Legacy records were unexpectedly backfilled';
  END IF;
END;
$$;
INSERT INTO "Club"("id","slug","name","status") VALUES ('club-a','fixture-a','Fixture A','ACTIVE'), ('club-b','fixture-b','Fixture B','ACTIVE');
INSERT INTO "Club"("id","slug","name") VALUES ('club-disabled','fixture-disabled','Fixture Disabled');
INSERT INTO "ClubMembership"("clubId","userId","role") VALUES ('club-a','fixture-user-a','OWNER'),('club-b','fixture-user-a','PARTICIPANT');
UPDATE "ClubMembership" SET "state"='ACTIVE',"joinedAt"="invitedAt" WHERE "clubId"='club-a' AND "userId"='fixture-user-a';
INSERT INTO "Contest"("id","ownerClubId","status") VALUES ('contest-a','club-a','SCHEDULED'),('contest-b','club-b','SCHEDULED');
INSERT INTO "Problem"("id","ownerClubId") VALUES ('problem-a','club-a'),('problem-b','club-b');
INSERT INTO "QuizTest"("id","ownerClubId") VALUES ('test-a','club-a'),('test-b','club-b');
INSERT INTO "QuizQuestion"("id","ownerClubId") VALUES ('question-a','club-a'),('question-b','club-b');
INSERT INTO "ContestProblem" VALUES ('contest-a','problem-a'),('contest-b','problem-b');
INSERT INTO "QuizTestItem" VALUES ('test-a','question-a'),('test-b','question-b');

DO $$
BEGIN
  IF (SELECT "status" FROM "Club" WHERE "id"='club-disabled') <> 'DISABLED' OR
     (SELECT "state" FROM "ClubMembership" WHERE "clubId"='club-b' AND "userId"='fixture-user-a') <> 'INVITED' THEN
    RAISE EXCEPTION 'Default authority unexpectedly enabled';
  END IF;
  IF (SELECT array_agg("id" ORDER BY "id") FROM "Contest" WHERE "isPublic"=true AND "status"<>'DRAFT' AND "ownerClubId" IS NULL)
     IS DISTINCT FROM ARRAY['legacy-scheduled']::TEXT[] THEN
    RAISE EXCEPTION 'Legacy public list privacy contract mismatch';
  END IF;

  BEGIN
    INSERT INTO "ClubMembership"("clubId","userId","role","state") VALUES ('club-a','fixture-user-b','REVIEWER','ACTIVE');
    RAISE EXCEPTION 'Accepted active membership with no joinedAt';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO "ClubMembership"("clubId","userId","role") VALUES ('club-a','fixture-user-a','REVIEWER');
    RAISE EXCEPTION 'Accepted duplicate membership';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO "ClubMembership"("clubId","userId","role") VALUES ('unknown-club','fixture-user-b','REVIEWER');
    RAISE EXCEPTION 'Accepted missing club';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO "ClubMembership"("clubId","userId","role") VALUES ('club-a','unknown-user','REVIEWER');
    RAISE EXCEPTION 'Accepted missing user';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO "Contest"("id","ownerClubId") VALUES ('unknown-contest','unknown-club');
    RAISE EXCEPTION 'Accepted unknown owner';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    UPDATE "Contest" SET "ownerClubId"='club-b' WHERE "id"='contest-a';
    RAISE EXCEPTION 'Accepted cross-club ownership change';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE "Problem" SET "ownerClubId"='club-a' WHERE "id"='legacy-problem';
    RAISE EXCEPTION 'Accepted legacy implicit ownership change';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE "QuizTest" SET "ownerClubId"=NULL WHERE "id"='test-a';
    RAISE EXCEPTION 'Accepted clearing owner';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE "ClubMembership" SET "clubId"='club-b' WHERE "clubId"='club-a' AND "userId"='fixture-user-a';
    RAISE EXCEPTION 'Accepted membership identity transfer';
  EXCEPTION WHEN check_violation THEN NULL; END;

  UPDATE "ClubMembership" SET "state"='REVOKED',"revokedAt"=CURRENT_TIMESTAMP WHERE "clubId"='club-a' AND "userId"='fixture-user-a';
  BEGIN
    UPDATE "ClubMembership" SET "state"='ACTIVE',"revokedAt"=NULL WHERE "clubId"='club-a' AND "userId"='fixture-user-a';
    RAISE EXCEPTION 'Accepted silent reopening revoked membership';
  EXCEPTION WHEN check_violation THEN NULL; END;

  BEGIN
    DELETE FROM "ClubMembership" WHERE "clubId"='club-a' AND "userId"='fixture-user-a';
    RAISE EXCEPTION 'Accepted membership deletion bypass';
  EXCEPTION WHEN check_violation THEN NULL; END;

  BEGIN
    INSERT INTO "ContestProblem" VALUES ('contest-a','problem-b');
    RAISE EXCEPTION 'Accepted foreign problem in contest';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO "ContestProblem" VALUES ('contest-a','legacy-problem');
    RAISE EXCEPTION 'Accepted legacy problem in club contest';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE "ContestProblem" SET "problemId"='problem-b' WHERE "contestId"='contest-a' AND "problemId"='problem-a';
    RAISE EXCEPTION 'Accepted foreign problem replacement';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO "QuizTestItem" VALUES ('test-a','question-b');
    RAISE EXCEPTION 'Accepted foreign question in quiz';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO "QuizTestItem" VALUES ('legacy-test','question-a');
    RAISE EXCEPTION 'Accepted club question in legacy quiz';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE "QuizTestItem" SET "questionId"='question-b' WHERE "testId"='test-a' AND "questionId"='question-a';
    RAISE EXCEPTION 'Accepted foreign question replacement';
  EXCEPTION WHEN check_violation THEN NULL; END;

  RAISE NOTICE 'PASS: synthetic native club migration, defaults, scope, revocation, owner, junction and legacy public discovery constraints';
END;
$$;
ROLLBACK;
