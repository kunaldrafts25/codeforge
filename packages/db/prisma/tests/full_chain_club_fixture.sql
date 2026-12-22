-- Synthetic current-schema content/tenancy fixture. Only exact source DB.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'codeforge_full_fixture_src' OR EXISTS(SELECT 1 FROM "Club") OR
     NOT EXISTS(SELECT 1 FROM "User" WHERE "id"='fixture-user-a') OR
     EXISTS(SELECT 1 FROM "Contest" WHERE "ownerClubId" IS NOT NULL) OR
     EXISTS(SELECT 1 FROM "Problem" WHERE "ownerClubId" IS NOT NULL) OR
     EXISTS(SELECT 1 FROM "QuizTest" WHERE "ownerClubId" IS NOT NULL) OR
     EXISTS(SELECT 1 FROM "QuizQuestion" WHERE "ownerClubId" IS NOT NULL) THEN
    RAISE EXCEPTION 'Full-chain fixture not isolated or unexpected ownership backfill';
  END IF;
END $$;
INSERT INTO "Club"("id","slug","name","status") VALUES ('club-a','fixture-club-a','Fixture A','ACTIVE'),('club-b','fixture-club-b','Fixture B','ACTIVE');
INSERT INTO "Club"("id","slug","name") VALUES ('club-disabled','fixture-disabled','Fixture Disabled');
INSERT INTO "ClubMembership"("clubId","userId","role") VALUES ('club-a','fixture-user-a','OWNER'),('club-b','fixture-user-a','PARTICIPANT');
UPDATE "ClubMembership" SET "state"='ACTIVE',"joinedAt"="invitedAt" WHERE "clubId"='club-a' AND "userId"='fixture-user-a';
UPDATE "ClubMembership" SET "state"='REVOKED',"revokedAt"=CURRENT_TIMESTAMP WHERE "clubId"='club-a' AND "userId"='fixture-user-a';
INSERT INTO "Contest"("id","slug","title","ownerClubId","isPublic","status","startTime","endTime","updatedAt")
VALUES ('contest-a','contest-a','Synthetic club A', 'club-a',true,'SCHEDULED','2027-01-01','2027-01-02',CURRENT_TIMESTAMP),
       ('contest-b','contest-b','Synthetic club B', 'club-b',true,'SCHEDULED','2027-01-01','2027-01-02',CURRENT_TIMESTAMP);
INSERT INTO "Problem"("id","slug","title","statementMd","inputFormat","outputFormat","constraints","difficultyBand","authorId","ownerClubId","updatedAt")
VALUES ('problem-a','problem-a','Synthetic A','Fixture','Fixture','Fixture','Fixture','easy','fixture-user-a','club-a',CURRENT_TIMESTAMP),
       ('problem-b','problem-b','Synthetic B','Fixture','Fixture','Fixture','Fixture','easy','fixture-user-b','club-b',CURRENT_TIMESTAMP);
INSERT INTO "ContestProblem"("contestId","problemId","label") VALUES ('contest-a','problem-a','A'),('contest-b','problem-b','B');
INSERT INTO "QuizTest"("id","slug","title","durationMinutes","sections","ownerClubId")
VALUES ('test-a','test-a','Synthetic quiz A',15,'[]','club-a'),('test-b','test-b','Synthetic quiz B',15,'[]','club-b');
INSERT INTO "QuizQuestion"("id","type","topic","stemMd","payload","difficultyBand","authorId","ownerClubId","updatedAt")
VALUES ('question-a','TRUE_FALSE','fixture','Synthetic A','{"correct":true}','easy','fixture-user-a','club-a',CURRENT_TIMESTAMP),
       ('question-b','TRUE_FALSE','fixture','Synthetic B','{"correct":true}','easy','fixture-user-b','club-b',CURRENT_TIMESTAMP);
INSERT INTO "QuizTestItem"("testId","questionId","section","orderIndex") VALUES ('test-a','question-a','Fixture',0),('test-b','question-b','Fixture',0);
-- Database-only immutability probe records, NOT validated application packages.
INSERT INTO "PracticeVersion"("id","problemId","number","authorId","package","packageHash")
VALUES ('version-a','problem-a',1,'fixture-user-a','{"fixture":true}',repeat('a',64));
INSERT INTO "ContestManifest"("id","contestId","title","slug","startTime","endTime","registrationOpensAt","registrationClosesAt","problems","manifestHash","runtimePolicyHash","authorId","reviewerId","status","approvedAt")
VALUES ('sealed-a','contest-a','Synthetic sealed manifest','contest-a','2027-01-01','2027-01-02','2026-12-30','2027-01-01','[]',repeat('a',64),repeat('b',64),'fixture-user-a','fixture-user-b','SEALED',CURRENT_TIMESTAMP);
COMMIT;
