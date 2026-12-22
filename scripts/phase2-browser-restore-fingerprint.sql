-- Representative browser/restore fixture fingerprint. Reads only disposable
-- synthetic databases and emits table identity, bounded row count/bytes and
-- SHA-256, never original rows. psql -qAt -v ON_ERROR_STOP=1.
\set ON_ERROR_STOP on
DO $guard$
BEGIN
  IF current_database() !~ '^phase2_[a-f0-9]{32}(_restore)?$' OR current_user <> 'phase2' THEN
    RAISE EXCEPTION 'Disposable browser restore fixture database required';
  END IF;
END;
$guard$;

-- Only session-local helper objects; no persistent application schema changes.
CREATE TEMP TABLE cf_fixture_fingerprint_session (unused boolean) ON COMMIT PRESERVE ROWS;
CREATE FUNCTION pg_temp.cf_fixture_fingerprint()
RETURNS TABLE(table_name text, row_count bigint, total_bytes bigint, fingerprint text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $fingerprint$
DECLARE
  expected text[] := ARRAY[
    'User','Club','ClubMembership','UserSession','VerificationToken','PasswordResetToken','AuditLog',
    'Problem','ProblemTest','ProblemSubtask','StarterCode','ReferenceSolution','ProblemHint','Editorial',
    'Contest','ContestProblem','ContestParticipant','Submission','SubmissionTestResult',
    'PracticeJudgeRuntime','PracticeVersion','PracticeJob','PracticeOutbox','PracticeSolve','RatingChange',
    'Hack','ContestManifest','ContestSubmission','ContestScoreboardSnapshot','ContestRatingLedger',
    'ContestDispute','ContestSettlementJob','QuizQuestion','QuizTest','QuizTestItem','QuizAttempt',
    'QuizResponse','ProctorEvent','ProctorRecording','PlagiarismMatch','Badge','UserBadge',
    'DailyChallenge','DailyPracticeAssignment','DailyPracticeWithdrawal','StudyPlan','Discussion',
    '_prisma_migrations'
  ];
  actual text[];
  rel text;
  max_row bigint;
  all_rows bigint := 0;
  all_bytes bigint := 0;
BEGIN
  SELECT array_agg(tablename::text ORDER BY tablename::text COLLATE "C") INTO actual
    FROM pg_catalog.pg_tables WHERE schemaname = 'public';
  IF actual IS DISTINCT FROM (SELECT array_agg(n ORDER BY n COLLATE "C") FROM unnest(expected) AS names(n)) THEN
    RAISE EXCEPTION 'Fixture public table set does not match all 47 models plus migration ledger';
  END IF;
  IF (SELECT count(*) FROM public."_prisma_migrations") <> 11 OR
     (SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) <> 11 THEN
    RAISE EXCEPTION 'Expected exactly 11 completed migrations';
  END IF;
  FOREACH rel IN ARRAY expected LOOP
    -- Detect overflow before materializing JSON. A boundary violation rejects
    -- the whole test rather than comparing a truncated prefix.
    EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM public.%I LIMIT 10001) AS bounded',rel)
      INTO row_count;
    IF row_count > 10000 THEN
      RAISE EXCEPTION 'Fixture row limit exceeded: %', rel;
    END IF;
    EXECUTE format($sql$
      WITH encoded AS (
        SELECT to_jsonb(t)::text AS raw FROM public.%I AS t
      ), hashed AS (
        SELECT octet_length(raw) AS bytes,
               encode(sha256(convert_to(raw,'UTF8')),'hex') AS digest
        FROM encoded
      )
      SELECT coalesce(sum(bytes),0)::bigint, coalesce(max(bytes),0)::bigint,
             encode(sha256(convert_to(coalesce(string_agg(digest,'' ORDER BY digest COLLATE "C"),''),'UTF8')),'hex')
      FROM hashed
    $sql$,rel) INTO total_bytes,max_row,fingerprint;
    all_rows := all_rows + row_count;
    all_bytes := all_bytes + total_bytes;
    IF max_row > 2097152 OR total_bytes > 33554432 OR all_rows > 100000 OR all_bytes > 67108864 THEN
      RAISE EXCEPTION 'Fixture fingerprint size budget exceeded: %', rel;
    END IF;
    table_name := rel;
    RETURN NEXT;
  END LOOP;
END;
$fingerprint$;

BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL bytea_output = 'hex';
SET LOCAL extra_float_digits = 3;
SELECT table_name, row_count, total_bytes, fingerprint
FROM pg_temp.cf_fixture_fingerprint()
ORDER BY table_name COLLATE "C";
COMMIT;
