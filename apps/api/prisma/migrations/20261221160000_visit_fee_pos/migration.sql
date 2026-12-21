-- Visit-fee POS: doctor/assistant till, invoices, and chamber-day close totals.

CREATE TYPE "AccountsManager" AS ENUM ('DOCTOR', 'ASSISTANT');
CREATE TYPE "VisitFeeReceiptStatus" AS ENUM ('ISSUED', 'VOID');

CREATE TABLE "doctor_accounts_settings" (
    "doctor_id" TEXT NOT NULL,
    "manager" "AccountsManager" NOT NULL DEFAULT 'DOCTOR',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "doctor_accounts_settings_pkey" PRIMARY KEY ("doctor_id")
);

CREATE TABLE "visit_fee_invoice_seq" (
    "doctor_id" TEXT NOT NULL,
    "last_no" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "visit_fee_invoice_seq_pkey" PRIMARY KEY ("doctor_id")
);

CREATE TABLE "visit_fee_receipts" (
    "id" TEXT NOT NULL,
    "invoice_no" TEXT NOT NULL,
    "doctor_id" TEXT NOT NULL,
    "chamber_id" TEXT NOT NULL,
    "patient_id" TEXT NOT NULL,
    "queue_item_id" TEXT,
    "visit_date" DATE NOT NULL,
    "fee_bdt" INTEGER NOT NULL,
    "tendered_bdt" INTEGER NOT NULL,
    "change_bdt" INTEGER NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'cash',
    "note" TEXT,
    "collected_by_id" TEXT NOT NULL,
    "status" "VisitFeeReceiptStatus" NOT NULL DEFAULT 'ISSUED',
    "void_reason" TEXT,
    "paid_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visit_fee_receipts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "chamber_day_closes" (
    "id" TEXT NOT NULL,
    "doctor_id" TEXT NOT NULL,
    "chamber_id" TEXT NOT NULL,
    "visit_date" DATE NOT NULL,
    "receipt_count" INTEGER NOT NULL,
    "fee_total_bdt" INTEGER NOT NULL,
    "tendered_total_bdt" INTEGER NOT NULL,
    "change_total_bdt" INTEGER NOT NULL,
    "closed_by_id" TEXT NOT NULL,
    "closed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,

    CONSTRAINT "chamber_day_closes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "visit_fee_receipts_invoice_no_key" ON "visit_fee_receipts"("invoice_no");
CREATE INDEX "visit_fee_receipts_doctor_id_visit_date_status_idx" ON "visit_fee_receipts"("doctor_id", "visit_date", "status");
CREATE INDEX "visit_fee_receipts_chamber_id_visit_date_status_idx" ON "visit_fee_receipts"("chamber_id", "visit_date", "status");
CREATE INDEX "visit_fee_receipts_queue_item_id_idx" ON "visit_fee_receipts"("queue_item_id");
CREATE INDEX "visit_fee_receipts_patient_id_visit_date_idx" ON "visit_fee_receipts"("patient_id", "visit_date");
CREATE UNIQUE INDEX "chamber_day_closes_doctor_id_chamber_id_visit_date_key" ON "chamber_day_closes"("doctor_id", "chamber_id", "visit_date");
CREATE INDEX "chamber_day_closes_doctor_id_visit_date_idx" ON "chamber_day_closes"("doctor_id", "visit_date");

ALTER TABLE "doctor_accounts_settings" ADD CONSTRAINT "doctor_accounts_settings_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "visit_fee_invoice_seq" ADD CONSTRAINT "visit_fee_invoice_seq_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "visit_fee_receipts" ADD CONSTRAINT "visit_fee_receipts_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_fee_receipts" ADD CONSTRAINT "visit_fee_receipts_chamber_id_fkey" FOREIGN KEY ("chamber_id") REFERENCES "chambers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_fee_receipts" ADD CONSTRAINT "visit_fee_receipts_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_fee_receipts" ADD CONSTRAINT "visit_fee_receipts_queue_item_id_fkey" FOREIGN KEY ("queue_item_id") REFERENCES "queue_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "visit_fee_receipts" ADD CONSTRAINT "visit_fee_receipts_collected_by_id_fkey" FOREIGN KEY ("collected_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "chamber_day_closes" ADD CONSTRAINT "chamber_day_closes_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "chamber_day_closes" ADD CONSTRAINT "chamber_day_closes_chamber_id_fkey" FOREIGN KEY ("chamber_id") REFERENCES "chambers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "chamber_day_closes" ADD CONSTRAINT "chamber_day_closes_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
