-- Additive, non-activated foundation. Existing root records remain legacy
-- platform-owned (NULL), not assigned using free-text User.organization.
CREATE TYPE "ClubStatus" AS ENUM ('DISABLED', 'ACTIVE', 'ARCHIVED');
CREATE TYPE "ClubMembershipRole" AS ENUM ('OWNER', 'ORGANIZER', 'SETTER', 'REVIEWER', 'MODERATOR', 'PARTICIPANT');
CREATE TYPE "ClubMembershipState" AS ENUM ('INVITED', 'ACTIVE', 'REVOKED');

CREATE TABLE "Club" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "ClubStatus" NOT NULL DEFAULT 'DISABLED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Club_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Club_slug_valid" CHECK (length("slug") BETWEEN 1 AND 128 AND "slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    CONSTRAINT "Club_name_valid" CHECK (length(btrim("name")) BETWEEN 1 AND 200)
);
CREATE UNIQUE INDEX "Club_slug_key" ON "Club"("slug");

CREATE TABLE "ClubMembership" (
    "clubId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "ClubMembershipRole" NOT NULL,
    "state" "ClubMembershipState" NOT NULL DEFAULT 'INVITED',
    "invitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "joinedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubMembership_pkey" PRIMARY KEY ("clubId", "userId"),
    CONSTRAINT "ClubMembership_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "ClubMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "ClubMembership_state_timestamps" CHECK (
        ("state" = 'INVITED' AND "joinedAt" IS NULL AND "revokedAt" IS NULL)
        OR ("state" = 'ACTIVE' AND "joinedAt" IS NOT NULL AND "joinedAt" >= "invitedAt" AND "revokedAt" IS NULL)
        OR ("state" = 'REVOKED' AND "revokedAt" IS NOT NULL AND "revokedAt" >= "invitedAt" AND
             ("joinedAt" IS NULL OR ("joinedAt" >= "invitedAt" AND "revokedAt" >= "joinedAt")))
    )
);
CREATE INDEX "ClubMembership_userId_state_idx" ON "ClubMembership"("userId", "state");
CREATE INDEX "ClubMembership_clubId_state_role_idx" ON "ClubMembership"("clubId", "state", "role");

ALTER TABLE "Contest" ADD COLUMN "ownerClubId" TEXT;
ALTER TABLE "Problem" ADD COLUMN "ownerClubId" TEXT;
ALTER TABLE "QuizTest" ADD COLUMN "ownerClubId" TEXT;
ALTER TABLE "QuizQuestion" ADD COLUMN "ownerClubId" TEXT;
ALTER TABLE "Contest" ADD CONSTRAINT "Contest_ownerClubId_fkey" FOREIGN KEY ("ownerClubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Problem" ADD CONSTRAINT "Problem_ownerClubId_fkey" FOREIGN KEY ("ownerClubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "QuizTest" ADD CONSTRAINT "QuizTest_ownerClubId_fkey" FOREIGN KEY ("ownerClubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "QuizQuestion" ADD CONSTRAINT "QuizQuestion_ownerClubId_fkey" FOREIGN KEY ("ownerClubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX "Contest_ownerClubId_idx" ON "Contest"("ownerClubId");
CREATE INDEX "Problem_ownerClubId_idx" ON "Problem"("ownerClubId");
CREATE INDEX "QuizTest_ownerClubId_idx" ON "QuizTest"("ownerClubId");
CREATE INDEX "QuizQuestion_ownerClubId_idx" ON "QuizQuestion"("ownerClubId");

-- Ownership is fixed at creation; legacy NULL is not transferable by normal updates.
-- Any future audited legacy handoff needs its own explicit reviewed migration.
CREATE FUNCTION cf_guard_club_root_owner() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."ownerClubId" IS DISTINCT FROM OLD."ownerClubId" THEN
        RAISE EXCEPTION 'Cannot change club root ownership' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "Contest_club_owner_immutable" BEFORE UPDATE OF "ownerClubId" ON "Contest" FOR EACH ROW EXECUTE FUNCTION cf_guard_club_root_owner();
CREATE TRIGGER "Problem_club_owner_immutable" BEFORE UPDATE OF "ownerClubId" ON "Problem" FOR EACH ROW EXECUTE FUNCTION cf_guard_club_root_owner();
CREATE TRIGGER "QuizTest_club_owner_immutable" BEFORE UPDATE OF "ownerClubId" ON "QuizTest" FOR EACH ROW EXECUTE FUNCTION cf_guard_club_root_owner();
CREATE TRIGGER "QuizQuestion_club_owner_immutable" BEFORE UPDATE OF "ownerClubId" ON "QuizQuestion" FOR EACH ROW EXECUTE FUNCTION cf_guard_club_root_owner();

-- Membership keys cannot be moved between users or clubs. Revocation is terminal
-- in this foundation; an audited reinvitation design must explicitly version it.
CREATE FUNCTION cf_guard_club_membership_identity() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."clubId" IS DISTINCT FROM OLD."clubId" OR NEW."userId" IS DISTINCT FROM OLD."userId"
       OR NEW."invitedAt" IS DISTINCT FROM OLD."invitedAt"
       OR (OLD."joinedAt" IS NOT NULL AND NEW."joinedAt" IS DISTINCT FROM OLD."joinedAt")
       OR (OLD."state" = 'REVOKED' AND
           (NEW."state" IS DISTINCT FROM OLD."state" OR NEW."role" IS DISTINCT FROM OLD."role"
            OR NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt" OR NEW."joinedAt" IS DISTINCT FROM OLD."joinedAt"))
       OR (OLD."state" = 'ACTIVE' AND NEW."state" = 'INVITED') THEN
        RAISE EXCEPTION 'Cannot move membership identity or reopen a revoked membership' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "ClubMembership_identity_guard" BEFORE UPDATE ON "ClubMembership" FOR EACH ROW EXECUTE FUNCTION cf_guard_club_membership_identity();

CREATE FUNCTION cf_guard_club_membership_delete() RETURNS TRIGGER LANGUAGE plpgsql AS $cf_delete$
BEGIN
    RAISE EXCEPTION 'Revoke club membership instead of deleting it' USING ERRCODE = '23514';
END;
$cf_delete$;
CREATE TRIGGER "ClubMembership_no_delete" BEFORE DELETE ON "ClubMembership" FOR EACH ROW EXECUTE FUNCTION cf_guard_club_membership_delete();

-- Root scope is inherited by child versions. Existing relational junctions
-- cannot attach another club's content or mix club and legacy platform scope.
-- ContestManifest's JSON assignment visibility/authorization remains an API gate.
CREATE FUNCTION cf_guard_club_contest_problem() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE contest_club TEXT; problem_club TEXT;
BEGIN
    SELECT "ownerClubId" INTO contest_club FROM public."Contest" WHERE "id" = NEW."contestId";
    SELECT "ownerClubId" INTO problem_club FROM public."Problem" WHERE "id" = NEW."problemId";
    IF contest_club IS DISTINCT FROM problem_club THEN
        RAISE EXCEPTION 'Contest/problem club scope mismatch' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "ContestProblem_club_scope_guard" BEFORE INSERT OR UPDATE OF "contestId", "problemId" ON "ContestProblem" FOR EACH ROW EXECUTE FUNCTION cf_guard_club_contest_problem();

CREATE FUNCTION cf_guard_club_quiz_item() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE test_club TEXT; question_club TEXT;
BEGIN
    SELECT "ownerClubId" INTO test_club FROM public."QuizTest" WHERE "id" = NEW."testId";
    SELECT "ownerClubId" INTO question_club FROM public."QuizQuestion" WHERE "id" = NEW."questionId";
    IF test_club IS DISTINCT FROM question_club THEN
        RAISE EXCEPTION 'Quiz test/question club scope mismatch' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "QuizTestItem_club_scope_guard" BEFORE INSERT OR UPDATE OF "testId", "questionId" ON "QuizTestItem" FOR EACH ROW EXECUTE FUNCTION cf_guard_club_quiz_item();
