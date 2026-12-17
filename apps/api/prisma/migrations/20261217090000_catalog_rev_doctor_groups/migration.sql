-- Delta sync for the offline catalogue and doctor data (FEATURE_PLAN §8.3).
--
-- Every catalogue row (medicines, clinical terms, preset groups) carries a
-- revision number. A doctor's computer keeps the highest revision it has and
-- asks for rows above it. Hidden rows (is_active = false) are the tombstones,
-- so catalogue rows are never hard-deleted.
--
-- Revisions must be handed out in commit order, or a client could read rev 101
-- before a slower transaction commits rev 100 and never see 100. So the
-- trigger takes a transaction-scoped advisory lock first: catalogue writes
-- queue behind each other (they are rare admin edits and imports), and a
-- revision is only visible once every lower one is.

CREATE SEQUENCE IF NOT EXISTS "catalog_rev_seq";
CREATE SEQUENCE IF NOT EXISTS "doctor_data_rev_seq";

CREATE OR REPLACE FUNCTION "catalog_next_rev"() RETURNS trigger AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('catalog_rev_seq'));
  NEW."rev" := nextval('catalog_rev_seq');
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "doctor_data_next_rev"() RETURNS trigger AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('doctor_data_rev_seq'));
  NEW."rev" := nextval('doctor_data_rev_seq');
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

-- AlterTable: existing rows get distinct revisions from the default.
ALTER TABLE "medicines" ADD COLUMN     "rev" BIGINT NOT NULL DEFAULT nextval('catalog_rev_seq'::regclass);
ALTER TABLE "clinical_terms" ADD COLUMN     "rev" BIGINT NOT NULL DEFAULT nextval('catalog_rev_seq'::regclass);
ALTER TABLE "preset_groups" ADD COLUMN     "rev" BIGINT NOT NULL DEFAULT nextval('catalog_rev_seq'::regclass);

-- CreateTable
CREATE TABLE "doctor_groups" (
    "id" TEXT NOT NULL,
    "doctor_id" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "use_count" INTEGER NOT NULL DEFAULT 0,
    "last_used_at" TIMESTAMP(3),
    "client_updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "rev" BIGINT NOT NULL DEFAULT nextval('doctor_data_rev_seq'::regclass),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "doctor_groups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "doctor_groups_doctor_id_rev_idx" ON "doctor_groups"("doctor_id", "rev");
CREATE INDEX "medicines_rev_idx" ON "medicines"("rev");
CREATE INDEX "clinical_terms_rev_idx" ON "clinical_terms"("rev");
CREATE INDEX "preset_groups_rev_idx" ON "preset_groups"("rev");

-- AddForeignKey
ALTER TABLE "doctor_groups" ADD CONSTRAINT "doctor_groups_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Triggers: a new revision on every insert and update, in commit order.
CREATE TRIGGER "medicines_rev" BEFORE INSERT OR UPDATE ON "medicines" FOR EACH ROW EXECUTE FUNCTION "catalog_next_rev"();
CREATE TRIGGER "clinical_terms_rev" BEFORE INSERT OR UPDATE ON "clinical_terms" FOR EACH ROW EXECUTE FUNCTION "catalog_next_rev"();
CREATE TRIGGER "preset_groups_rev" BEFORE INSERT OR UPDATE ON "preset_groups" FOR EACH ROW EXECUTE FUNCTION "catalog_next_rev"();
CREATE TRIGGER "doctor_groups_rev" BEFORE INSERT OR UPDATE ON "doctor_groups" FOR EACH ROW EXECUTE FUNCTION "doctor_data_next_rev"();
