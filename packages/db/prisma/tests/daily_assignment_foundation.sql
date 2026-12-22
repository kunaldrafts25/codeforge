-- Synthetic fixture only. Apply all migrations to a fresh disposable database
-- named codeforge_daily_fixture before running this script. No judge or API.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'codeforge_daily_fixture' OR EXISTS(SELECT 1 FROM "User")
      OR EXISTS(SELECT 1 FROM "DailyPracticeAssignment") OR EXISTS(SELECT 1 FROM "DailyChallenge") THEN
    RAISE EXCEPTION 'Daily assignment test requires isolated empty database';
  END IF;
END $$;

INSERT INTO "User"("id","email","username","role","emailVerifiedAt","updatedAt")
VALUES ('daily-author','daily-author@example.invalid','daily-author','PROBLEM_SETTER',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
       ('daily-reviewer','daily-reviewer@example.invalid','daily-reviewer','REVIEWER',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
       ('daily-admin','daily-admin@example.invalid','daily-admin','ADMIN',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
       ('daily-user','daily-user@example.invalid','daily-user','USER',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
       ('daily-unverified','daily-unverified@example.invalid','daily-unverified','ADMIN',NULL,CURRENT_TIMESTAMP);
INSERT INTO "Club"("id","slug","name","status") VALUES ('daily-club','daily-fixture-club','Fixture','ACTIVE');
INSERT INTO "Problem"("id","slug","title","statementMd","inputFormat","outputFormat","constraints","difficultyBand","authorId","ownerClubId","status","isPublic","version","updatedAt")
SELECT 'daily-problem-'||i,'daily-problem-'||i,'Fixture '||i,'Fixture','Fixture','Fixture','Fixture','easy','daily-author',
       CASE WHEN i=3 THEN 'daily-club' ELSE NULL END,'PUBLISHED'::"ProblemStatus",i<>4,1,CURRENT_TIMESTAMP
FROM generate_series(1,6) AS f(i);
-- Fake structural metadata only: no assertion of actual reference execution.
INSERT INTO "PracticeVersion"("id","problemId","number","authorId","package","packageHash","status","validation","reviewerId","rightsBasis","approvedAt","publishedAt")
SELECT 'daily-version-'||i,'daily-problem-'||i,1,'daily-author','{"fixture":true}',repeat('a',64),'PUBLISHED',
       jsonb_build_object('executed',true,'packageHash',repeat('a',64),'policyHash',repeat('b',64),'jobs',jsonb_build_array('fixture-job-'||i)),
       'daily-reviewer','Original synthetic test fixture','2000-01-01','2000-01-01'
FROM generate_series(1,6) AS f(i);
INSERT INTO "AuditLog"("id","actorId","action","target","payload","createdAt")
SELECT 'daily-audit-'||i,'daily-reviewer','practice.publish','daily-version-'||i,
       jsonb_build_object('packageHash',repeat('a',64),'policyHash',repeat('b',64),'rightsBasis','Original synthetic test fixture','rightsConfirmed',true),
       '2000-01-01'
FROM generate_series(1,6) AS f(i);
-- Existing historical row is deliberately not version-bound and cannot be re-used.
INSERT INTO "DailyChallenge"("date","problemId") VALUES ('2000-01-01','daily-problem-6');

CREATE FUNCTION pg_temp.assign_daily(aid text, p integer, v integer, d date, by_id text DEFAULT 'daily-admin',
    audit_id text DEFAULT NULL, pol text DEFAULT repeat('b',64), reviewer_id text DEFAULT 'daily-reviewer')
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "DailyPracticeAssignment"("id","day","problemId","versionId","packageHash","policyHash",
      "rightsBasis","reviewerId","publicationAuditId","releaseApprovedAt","releasePublishedAt","assignedById")
  VALUES(aid,d,'daily-problem-'||p,'daily-version-'||v,repeat('a',64),pol,'Original synthetic test fixture',
      reviewer_id,COALESCE(audit_id,'daily-audit-'||v),'2000-01-01','2000-01-01',by_id);
END $$;

DO $$
DECLARE d date := (statement_timestamp() AT TIME ZONE 'UTC')::date;
BEGIN
  PERFORM pg_temp.assign_daily('daily-a1',1,1,d);
  -- Same date, another canonical problem and distinct audit.
  BEGIN
    PERFORM pg_temp.assign_daily('daily-dup-date',2,2,d);
    RAISE EXCEPTION 'duplicate UTC date accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.assign_daily('daily-cross-version',2,1,d+1);
    RAISE EXCEPTION 'mismatched version accepted';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.assign_daily('daily-club-assignment',3,3,d+1);
    RAISE EXCEPTION 'club-owned problem accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.assign_daily('daily-private',4,4,d+1);
    RAISE EXCEPTION 'private problem accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.assign_daily('daily-unverified-test',2,2,d+1,'daily-unverified');
    RAISE EXCEPTION 'unverified operator accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.assign_daily('daily-user-test',2,2,d+1,'daily-user');
    RAISE EXCEPTION 'unprivileged operator accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.assign_daily('daily-bad-audit',2,2,d+1,'daily-admin','daily-audit-1');
    RAISE EXCEPTION 'foreign audit accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.assign_daily('daily-bad-policy',2,2,d+1,'daily-admin',NULL,repeat('c',64));
    RAISE EXCEPTION 'wrong policy accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.assign_daily('daily-bad-reviewer',2,2,d+1,'daily-admin',NULL,repeat('b',64),'daily-author');
    RAISE EXCEPTION 'author reviewed own package';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.assign_daily('daily-legacy-repeat',6,6,d+1);
    RAISE EXCEPTION 'legacy canonical problem re-used';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.assign_daily('daily-past',2,2,d-1);
    RAISE EXCEPTION 'past assignment accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE "PracticeVersion" SET "status"='WITHDRAWN',"withdrawnAt"=CURRENT_TIMESTAMP WHERE id='daily-version-5';
  BEGIN
    PERFORM pg_temp.assign_daily('daily-withdrawn-version',5,5,d+1);
    RAISE EXCEPTION 'withdrawn release accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE "AuditLog" SET "payload"=jsonb_set(payload,'{rightsConfirmed}','false') WHERE id='daily-audit-2';
  BEGIN
    PERFORM pg_temp.assign_daily('daily-bad-rights',2,2,d+1);
    RAISE EXCEPTION 'unconfirmed rights accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE "AuditLog" SET "payload"=jsonb_set(payload,'{rightsConfirmed}','true') WHERE id='daily-audit-2';
  UPDATE "PracticeVersion" SET "validation"=jsonb_set(validation,'{executed}','false') WHERE id='daily-version-2';
  BEGIN
    PERFORM pg_temp.assign_daily('daily-unexecuted',2,2,d+1);
    RAISE EXCEPTION 'unexecuted metadata accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE "PracticeVersion" SET "validation"=jsonb_set(validation,'{executed}','true') WHERE id='daily-version-2';
  UPDATE "User" SET "isBanned"=true WHERE id='daily-reviewer';
  BEGIN
    PERFORM pg_temp.assign_daily('daily-banned-review',2,2,d+1);
    RAISE EXCEPTION 'banned reviewer accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE "User" SET "isBanned"=false WHERE id='daily-reviewer';
  PERFORM pg_temp.assign_daily('daily-a2',2,2,d+1);
  BEGIN
    UPDATE "DailyPracticeAssignment" SET "day"=d+2 WHERE id='daily-a1';
    RAISE EXCEPTION 'assignment edited';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM "DailyPracticeAssignment" WHERE id='daily-a1';
    RAISE EXCEPTION 'assignment deleted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE "AuditLog" SET "target"='forged' WHERE id='daily-audit-1';
    RAISE EXCEPTION 'publication audit edited';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO "DailyPracticeWithdrawal"("assignmentId","actorId","reason") VALUES ('daily-a1','daily-user','Synthetic withdrawal attempt');
    RAISE EXCEPTION 'unprivileged withdrawal accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO "DailyPracticeWithdrawal"("assignmentId","actorId","reason") VALUES ('daily-a1','daily-admin','Synthetic withdrawal reason');
  BEGIN
    DELETE FROM "DailyPracticeWithdrawal" WHERE "assignmentId"='daily-a1';
    RAISE EXCEPTION 'withdrawal tombstone deleted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- Publishing a new version remains allowed; it cannot re-use the canonical activity.
  UPDATE "PracticeVersion" SET "status"='WITHDRAWN',"withdrawnAt"=CURRENT_TIMESTAMP WHERE id='daily-version-1';
  UPDATE "Problem" SET "version"=2 WHERE id='daily-problem-1';
  INSERT INTO "PracticeVersion"("id","problemId","number","authorId","package","packageHash","status","validation","reviewerId","rightsBasis","approvedAt","publishedAt")
  VALUES ('daily-version-7','daily-problem-1',2,'daily-author','{"fixture":true}',repeat('a',64),'PUBLISHED',
    jsonb_build_object('executed',true,'packageHash',repeat('a',64),'policyHash',repeat('b',64),'jobs',jsonb_build_array('fixture-job-7')),
    'daily-reviewer','Original synthetic test fixture','2000-01-01','2000-01-01');
  INSERT INTO "AuditLog"("id","actorId","action","target","payload","createdAt")
  VALUES ('daily-audit-7','daily-reviewer','practice.publish','daily-version-7',
    jsonb_build_object('packageHash',repeat('a',64),'policyHash',repeat('b',64),'rightsBasis','Original synthetic test fixture','rightsConfirmed',true),'2000-01-01');
  BEGIN
    PERFORM pg_temp.assign_daily('daily-canonical-repeat',1,7,d+2);
    RAISE EXCEPTION 'canonical repeat after withdrawal accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  IF (SELECT count(*) FROM "DailyPracticeAssignment")<>2 OR (SELECT count(*) FROM "DailyPracticeWithdrawal")<>1
      OR (SELECT count(*) FROM "DailyChallenge")<>1 THEN
    RAISE EXCEPTION 'unexpected row count or legacy mutation';
  END IF;
END $$;
ROLLBACK;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "DailyPracticeAssignment") OR EXISTS (SELECT 1 FROM "DailyPracticeWithdrawal")
    OR EXISTS (SELECT 1 FROM "DailyChallenge") OR EXISTS (SELECT 1 FROM "User") THEN
    RAISE EXCEPTION 'fixture did not roll back cleanly';
  END IF;
END $$;
\echo Daily assignment fixture and rollback passed
