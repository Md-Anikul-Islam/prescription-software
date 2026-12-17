-- Per-doctor terms, usual doses, medicine use and editor prefs, synced like doctor_groups (C-03, C-04).
-- CreateTable
CREATE TABLE "doctor_items" (
    "id" TEXT NOT NULL,
    "doctor_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "use_count" INTEGER NOT NULL DEFAULT 0,
    "last_used_at" TIMESTAMP(3),
    "client_updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "rev" BIGINT NOT NULL DEFAULT nextval('doctor_data_rev_seq'::regclass),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "doctor_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "doctor_items_doctor_id_rev_idx" ON "doctor_items"("doctor_id", "rev");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_items_doctor_id_kind_key_key" ON "doctor_items"("doctor_id", "kind", "key");

-- AddForeignKey
ALTER TABLE "doctor_items" ADD CONSTRAINT "doctor_items_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A new revision on every insert and update, in commit order (function from 20261217090000).
CREATE TRIGGER "doctor_items_rev" BEFORE INSERT OR UPDATE ON "doctor_items" FOR EACH ROW EXECUTE FUNCTION "doctor_data_next_rev"();
