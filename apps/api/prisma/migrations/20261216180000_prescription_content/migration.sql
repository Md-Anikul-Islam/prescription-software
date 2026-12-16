-- Structured prescription content, schema v2 (FEATURE_PLAN §11.2, part of F-03).
-- Legacy text fields and medication lines are still written alongside it.
ALTER TABLE "prescriptions" ADD COLUMN "content" JSONB;
ALTER TABLE "prescriptions" ADD COLUMN "schema_version" INTEGER NOT NULL DEFAULT 1;
