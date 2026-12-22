-- Synthetic legacy fixture for exact full-chain rehearsal. Use ONLY a fresh
-- isolated codeforge_full_fixture_src database with baseline migration applied.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'codeforge_full_fixture_src' OR EXISTS(SELECT 1 FROM "User")
      OR to_regclass('public."Club"') IS NOT NULL THEN
    RAISE EXCEPTION 'Full-chain fixture requires new isolated baseline database';
  END IF;
END $$;
INSERT INTO "User"("id","email","username","organization","updatedAt")
VALUES ('fixture-user-a','fixture-a@example.invalid','fixture-a','fixture-club-a',CURRENT_TIMESTAMP),
       ('fixture-user-b','fixture-b@example.invalid','fixture-b','fixture-club-a',CURRENT_TIMESTAMP);
INSERT INTO "Contest"("id","slug","title","isPublic","status","startTime","endTime","updatedAt")
VALUES ('legacy-contest','legacy-contest','Synthetic legacy draft',true,'DRAFT','2027-01-01','2027-01-02',CURRENT_TIMESTAMP),
       ('legacy-scheduled','legacy-scheduled','Synthetic legacy scheduled',true,'SCHEDULED','2027-01-01','2027-01-02',CURRENT_TIMESTAMP),
       ('legacy-private','legacy-private','Synthetic legacy private',false,'SCHEDULED','2027-01-01','2027-01-02',CURRENT_TIMESTAMP);
INSERT INTO "Problem"("id","slug","title","statementMd","inputFormat","outputFormat","constraints","difficultyBand","authorId","updatedAt")
VALUES ('legacy-problem','legacy-problem','Synthetic legacy problem','Fixture only','Fixture input','Fixture output','Fixture bounds','easy','fixture-user-a',CURRENT_TIMESTAMP);
INSERT INTO "ContestProblem"("contestId","problemId","label") VALUES ('legacy-contest','legacy-problem','A');
INSERT INTO "ContestParticipant"("contestId","userId") VALUES ('legacy-scheduled','fixture-user-b');
INSERT INTO "QuizTest"("id","slug","title","durationMinutes","sections") VALUES
('legacy-test','legacy-test','Synthetic legacy quiz',15,'[{"name":"Objective","durationMinutes":15,"numQuestions":1,"scoringPolicy":{"marksPerCorrect":1,"negativeMarks":0}}]'::jsonb);
INSERT INTO "QuizQuestion"("id","type","topic","stemMd","payload","difficultyBand","authorId","updatedAt")
VALUES ('legacy-question','TRUE_FALSE','fixture','Synthetic fixture statement','{"correct":true}'::jsonb,'easy','fixture-user-a',CURRENT_TIMESTAMP);
INSERT INTO "QuizTestItem"("testId","questionId","section","orderIndex") VALUES ('legacy-test','legacy-question','Objective',0);
INSERT INTO "QuizAttempt"("id","testId","userId","seed","startedAt") VALUES ('legacy-attempt','legacy-test','fixture-user-b','synthetic-fixture','2026-12-22T00:00:00Z');
INSERT INTO "QuizResponse"("id","attemptId","questionId","presentedOrder","answerPayload","firstShownAt","lastChangedAt","totalTimeSeconds")
VALUES ('legacy-response','legacy-attempt','legacy-question',0,'{"value":true}',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,1);
COMMIT;
