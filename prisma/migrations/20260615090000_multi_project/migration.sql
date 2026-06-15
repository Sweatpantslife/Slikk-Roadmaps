-- Multi-project support: introduce Project + ProjectMember, scope Post and
-- ChangelogEntry to a project (replacing the free-form `appId` tag), and
-- backfill existing rows so the new columns can be made NOT NULL.

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tagline" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectMember" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'ADMIN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Project_slug_key" ON "Project"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectMember_projectId_userId_key" ON "ProjectMember"("projectId", "userId");

-- CreateIndex
CREATE INDEX "ProjectMember_userId_idx" ON "ProjectMember"("userId");

-- AlterTable: add the project columns nullable first so we can backfill.
ALTER TABLE "Post" ADD COLUMN "projectId" TEXT;
ALTER TABLE "ChangelogEntry" ADD COLUMN "projectId" TEXT;

-- Backfill: a catch-all "general" project (also covers cross-app rows), plus
-- one project per distinct existing appId. md5(random()...) yields a stable
-- TEXT id without needing the pgcrypto extension.
INSERT INTO "Project" ("id", "slug", "name", "updatedAt")
VALUES (md5(random()::text || clock_timestamp()::text), 'general', 'General', CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "Project" ("id", "slug", "name", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text || a), a, initcap(a), CURRENT_TIMESTAMP
FROM (
    SELECT DISTINCT "appId" AS a FROM "Post" WHERE "appId" IS NOT NULL
    UNION
    SELECT DISTINCT "appId" AS a FROM "ChangelogEntry" WHERE "appId" IS NOT NULL
) s
ON CONFLICT ("slug") DO NOTHING;

UPDATE "Post" p SET "projectId" = pr."id" FROM "Project" pr WHERE p."appId" = pr."slug";
UPDATE "Post" SET "projectId" = (SELECT "id" FROM "Project" WHERE "slug" = 'general') WHERE "projectId" IS NULL;

UPDATE "ChangelogEntry" c SET "projectId" = pr."id" FROM "Project" pr WHERE c."appId" = pr."slug";
UPDATE "ChangelogEntry" SET "projectId" = (SELECT "id" FROM "Project" WHERE "slug" = 'general') WHERE "projectId" IS NULL;

-- Enforce NOT NULL now that every row has a project.
ALTER TABLE "Post" ALTER COLUMN "projectId" SET NOT NULL;
ALTER TABLE "ChangelogEntry" ALTER COLUMN "projectId" SET NOT NULL;

-- Drop the superseded indexes and the old appId tag.
DROP INDEX "Post_status_idx";
DROP INDEX "Post_category_idx";
ALTER TABLE "Post" DROP COLUMN "appId";
ALTER TABLE "ChangelogEntry" DROP COLUMN "appId";

-- CreateIndex
CREATE INDEX "Post_projectId_status_idx" ON "Post"("projectId", "status");

-- CreateIndex
CREATE INDEX "Post_projectId_category_idx" ON "Post"("projectId", "category");

-- DropIndex / CreateIndex: changelog publish ordering is now per project.
DROP INDEX "ChangelogEntry_published_publishedAt_idx";
CREATE INDEX "ChangelogEntry_projectId_published_publishedAt_idx" ON "ChangelogEntry"("projectId", "published", "publishedAt");

-- AddForeignKey
ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangelogEntry" ADD CONSTRAINT "ChangelogEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
