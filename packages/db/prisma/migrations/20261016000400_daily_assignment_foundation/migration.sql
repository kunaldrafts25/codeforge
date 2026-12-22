-- Additive internal-only daily assignment foundation. Do not backfill legacy DailyChallenge.
BEGIN;

CREATE UNIQUE INDEX "PracticeVersion_id_problemId_key" ON "PracticeVersion"("id","problemId");

CREATE TABLE "DailyPracticeAssignment" (
    "id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'GLOBAL',
    "problemId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "packageHash" TEXT NOT NULL,
    "policyHash" TEXT NOT NULL,
    "rightsBasis" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "publicationAuditId" TEXT NOT NULL,
    "releaseApprovedAt" TIMESTAMP(3) NOT NULL,
    "releasePublishedAt" TIMESTAMP(3) NOT NULL,
    "assignedById" TEXT NOT NULL,
    "assignedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DailyPracticeAssignment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DailyPracticeAssignment_bounds" CHECK (
        "scope" = 'GLOBAL' AND "packageHash" ~ '^[0-9a-f]{64}$'
        AND "policyHash" ~ '^[0-9a-f]{64}$'
        AND char_length(btrim("rightsBasis")) >= 10 AND char_length("rightsBasis") <= 1000
        AND "releaseApprovedAt" <= "releasePublishedAt"
        AND "releasePublishedAt" <= "day"::timestamp
        AND "releasePublishedAt" <= ("assignedAt" AT TIME ZONE 'UTC')
        AND "day" >= ("assignedAt" AT TIME ZONE 'UTC')::date
    )
);
CREATE UNIQUE INDEX "DailyPracticeAssignment_day_key" ON "DailyPracticeAssignment"("day");
CREATE UNIQUE INDEX "DailyPracticeAssignment_problemId_key" ON "DailyPracticeAssignment"("problemId");
CREATE UNIQUE INDEX "DailyPracticeAssignment_publicationAuditId_key" ON "DailyPracticeAssignment"("publicationAuditId");
CREATE INDEX "DailyPracticeAssignment_versionId_problemId_idx" ON "DailyPracticeAssignment"("versionId","problemId");

ALTER TABLE "DailyPracticeAssignment"
    ADD CONSTRAINT "DailyPracticeAssignment_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    ADD CONSTRAINT "DailyPracticeAssignment_versionId_problemId_fkey" FOREIGN KEY ("versionId","problemId") REFERENCES "PracticeVersion"("id","problemId") ON DELETE RESTRICT ON UPDATE RESTRICT,
    ADD CONSTRAINT "DailyPracticeAssignment_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    ADD CONSTRAINT "DailyPracticeAssignment_publicationAuditId_fkey" FOREIGN KEY ("publicationAuditId") REFERENCES "AuditLog"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    ADD CONSTRAINT "DailyPracticeAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE "DailyPracticeWithdrawal" (
    "assignmentId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "withdrawnAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DailyPracticeWithdrawal_pkey" PRIMARY KEY ("assignmentId"),
    CONSTRAINT "DailyPracticeWithdrawal_reason_check" CHECK (char_length(btrim("reason")) >= 10 AND char_length("reason") <= 1000)
);
ALTER TABLE "DailyPracticeWithdrawal"
    ADD CONSTRAINT "DailyPracticeWithdrawal_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "DailyPracticeAssignment"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    ADD CONSTRAINT "DailyPracticeWithdrawal_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- This validates evidence bindings, not the identity of a database client or
-- execution of arbitrary code. A future authenticated server use must still
-- verify live policy and underlying accepted reference-validation results.
CREATE FUNCTION cf_daily_assignment_check() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
    p record;
    v record;
    a record;
    reviewer record;
    op_user record;
BEGIN
    -- Timestamp comes from the database, not the proposed assignment input.
    NEW."assignedAt" := statement_timestamp();
    IF NEW."day" < (NEW."assignedAt" AT TIME ZONE 'UTC')::date THEN
        RAISE EXCEPTION 'Daily assignment must not be backdated' USING ERRCODE='23514';
    END IF;
    -- Historical rows reserve their date/problem but are never promoted.
    IF EXISTS (SELECT 1 FROM public."DailyChallenge"
               WHERE "date"=NEW."day" OR "problemId"=NEW."problemId") THEN
        RAISE EXCEPTION 'Legacy daily assignment is reserved but not version-bound' USING ERRCODE='23514';
    END IF;
    SELECT * INTO p FROM public."Problem" WHERE id=NEW."problemId" FOR SHARE;
    IF NOT FOUND OR p."ownerClubId" IS NOT NULL OR p.status <> 'PUBLISHED' OR NOT p."isPublic" THEN
        RAISE EXCEPTION 'Daily assignment requires global public problem' USING ERRCODE='23514';
    END IF;
    SELECT * INTO v FROM public."PracticeVersion" WHERE id=NEW."versionId" AND "problemId"=NEW."problemId" FOR SHARE;
    IF NOT FOUND OR v.status <> 'PUBLISHED' OR v."withdrawnAt" IS NOT NULL OR v.number<>p.version
        OR v."authorId"=NEW."reviewerId" OR v."reviewerId" IS DISTINCT FROM NEW."reviewerId"
        OR v."packageHash" IS DISTINCT FROM NEW."packageHash"
        OR v."rightsBasis" IS DISTINCT FROM NEW."rightsBasis"
        OR v."approvedAt" IS DISTINCT FROM NEW."releaseApprovedAt"
        OR v."publishedAt" IS DISTINCT FROM NEW."releasePublishedAt" THEN
        RAISE EXCEPTION 'Daily assignment does not bind exact reviewed current version' USING ERRCODE='23514';
    END IF;
    IF v.validation->'executed' IS DISTINCT FROM 'true'::jsonb
        OR v.validation->>'packageHash' IS DISTINCT FROM NEW."packageHash"
        OR v.validation->>'policyHash' IS DISTINCT FROM NEW."policyHash"
        OR jsonb_typeof(v.validation->'jobs') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Daily assignment validation provenance mismatch' USING ERRCODE='23514';
    END IF;
    IF jsonb_array_length(v.validation->'jobs') NOT BETWEEN 1 AND 100
        OR EXISTS(SELECT 1 FROM jsonb_array_elements(v.validation->'jobs') AS job(value) WHERE jsonb_typeof(job.value) <> 'string')
        OR (SELECT count(DISTINCT job.value) FROM jsonb_array_elements_text(v.validation->'jobs') AS job(value)) <> jsonb_array_length(v.validation->'jobs') THEN
        RAISE EXCEPTION 'Daily assignment validation jobs invalid' USING ERRCODE='23514';
    END IF;
    SELECT * INTO a FROM public."AuditLog" WHERE id=NEW."publicationAuditId" FOR SHARE;
    IF NOT FOUND OR a.action <> 'practice.publish' OR a.target IS DISTINCT FROM NEW."versionId"
        OR a."actorId" IS DISTINCT FROM NEW."reviewerId" OR a."createdAt" > NEW."day"::timestamp
        OR a."createdAt" > (NEW."assignedAt" AT TIME ZONE 'UTC')
        OR a.payload->>'packageHash' IS DISTINCT FROM NEW."packageHash"
        OR a.payload->>'policyHash' IS DISTINCT FROM NEW."policyHash"
        OR a.payload->>'rightsBasis' IS DISTINCT FROM NEW."rightsBasis"
        OR a.payload->'rightsConfirmed' IS DISTINCT FROM 'true'::jsonb THEN
        RAISE EXCEPTION 'Daily assignment publication audit mismatch' USING ERRCODE='23514';
    END IF;
    SELECT role,"emailVerifiedAt","isBanned" INTO reviewer FROM public."User" WHERE id=NEW."reviewerId" FOR SHARE;
    IF NOT FOUND OR reviewer.role NOT IN ('REVIEWER','ADMIN','SUPER_ADMIN')
        OR reviewer."emailVerifiedAt" IS NULL OR reviewer."isBanned" THEN
        RAISE EXCEPTION 'Daily assignment needs independent verified reviewer' USING ERRCODE='23514';
    END IF;
    SELECT role,"emailVerifiedAt","isBanned" INTO op_user FROM public."User" WHERE id=NEW."assignedById" FOR SHARE;
    IF NOT FOUND OR op_user.role NOT IN ('ADMIN','SUPER_ADMIN')
        OR op_user."emailVerifiedAt" IS NULL OR op_user."isBanned" THEN
        RAISE EXCEPTION 'Daily assignment requires global verified operator' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "DailyPracticeAssignment_validate" BEFORE INSERT ON "DailyPracticeAssignment"
    FOR EACH ROW EXECUTE FUNCTION cf_daily_assignment_check();

CREATE FUNCTION cf_daily_withdrawal_check() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
    assigned TIMESTAMPTZ;
    op_user record;
BEGIN
    SELECT "assignedAt" INTO assigned FROM public."DailyPracticeAssignment" WHERE id=NEW."assignmentId" FOR SHARE;
    NEW."withdrawnAt" := statement_timestamp();
    IF NOT FOUND OR NEW."withdrawnAt" < assigned THEN
        RAISE EXCEPTION 'Daily withdrawal timestamp invalid' USING ERRCODE='23514';
    END IF;
    SELECT role,"emailVerifiedAt","isBanned" INTO op_user FROM public."User" WHERE id=NEW."actorId" FOR SHARE;
    IF NOT FOUND OR op_user.role NOT IN ('ADMIN','SUPER_ADMIN')
        OR op_user."emailVerifiedAt" IS NULL OR op_user."isBanned" THEN
        RAISE EXCEPTION 'Daily withdrawal requires global verified operator' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "DailyPracticeWithdrawal_validate" BEFORE INSERT ON "DailyPracticeWithdrawal"
    FOR EACH ROW EXECUTE FUNCTION cf_daily_withdrawal_check();

CREATE FUNCTION cf_daily_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
    RAISE EXCEPTION 'Daily assignment history is append-only' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER "DailyPracticeAssignment_immutable" BEFORE UPDATE OR DELETE ON "DailyPracticeAssignment"
    FOR EACH ROW EXECUTE FUNCTION cf_daily_immutable();
CREATE TRIGGER "DailyPracticeWithdrawal_immutable" BEFORE UPDATE OR DELETE ON "DailyPracticeWithdrawal"
    FOR EACH ROW EXECUTE FUNCTION cf_daily_immutable();

-- Preserve referenced evidence; unrelated historic AuditLog behavior unchanged.
CREATE FUNCTION cf_daily_protect_publication_audit() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM public."DailyPracticeAssignment" WHERE "publicationAuditId"=OLD.id) THEN
        RAISE EXCEPTION 'Daily publication provenance is immutable' USING ERRCODE='23514';
    END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "AuditLog_daily_publication_immutable" BEFORE UPDATE OR DELETE ON "AuditLog"
    FOR EACH ROW EXECUTE FUNCTION cf_daily_protect_publication_audit();

COMMIT;
