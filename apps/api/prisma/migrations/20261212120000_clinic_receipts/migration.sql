-- Clinic cash ledger + doctor revenue share percent
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "revenue_share_percent" INTEGER DEFAULT 50;

CREATE TABLE IF NOT EXISTS "clinic_receipts" (
    "id" TEXT NOT NULL,
    "receipt_no" TEXT NOT NULL,
    "chamber_id" TEXT NOT NULL,
    "patient_id" TEXT,
    "doctor_id" TEXT,
    "queue_item_id" TEXT,
    "gross_bdt" INTEGER NOT NULL,
    "discount_bdt" INTEGER NOT NULL DEFAULT 0,
    "net_bdt" INTEGER NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'cash',
    "note" TEXT,
    "collected_by_id" TEXT,
    "paid_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "visit_date" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clinic_receipts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "clinic_receipts_receipt_no_key" ON "clinic_receipts"("receipt_no");
CREATE INDEX IF NOT EXISTS "clinic_receipts_chamber_id_visit_date_idx" ON "clinic_receipts"("chamber_id", "visit_date");
CREATE INDEX IF NOT EXISTS "clinic_receipts_doctor_id_visit_date_idx" ON "clinic_receipts"("doctor_id", "visit_date");
CREATE INDEX IF NOT EXISTS "clinic_receipts_paid_at_idx" ON "clinic_receipts"("paid_at");

DO $$ BEGIN
  ALTER TABLE "clinic_receipts" ADD CONSTRAINT "clinic_receipts_chamber_id_fkey"
    FOREIGN KEY ("chamber_id") REFERENCES "chambers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "clinic_receipts" ADD CONSTRAINT "clinic_receipts_patient_id_fkey"
    FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "clinic_receipts" ADD CONSTRAINT "clinic_receipts_doctor_id_fkey"
    FOREIGN KEY ("doctor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "clinic_receipts" ADD CONSTRAINT "clinic_receipts_queue_item_id_fkey"
    FOREIGN KEY ("queue_item_id") REFERENCES "queue_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "clinic_receipts" ADD CONSTRAINT "clinic_receipts_collected_by_id_fkey"
    FOREIGN KEY ("collected_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
