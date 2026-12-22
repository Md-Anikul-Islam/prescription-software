-- CreateEnum
CREATE TYPE "BillingPaymentStatus" AS ENUM ('INITIATED', 'PENDING', 'PAID', 'FAILED', 'CANCELLED', 'EXPIRED', 'REVIEW');

-- CreateEnum
CREATE TYPE "BillingInvoiceStatus" AS ENUM ('ISSUED', 'PAID', 'VOID');

-- AlterTable
ALTER TABLE "subscription_plans" ADD COLUMN "description" TEXT,
ADD COLUMN "description_bn" TEXT,
ADD COLUMN "badge" TEXT,
ADD COLUMN "trial_days" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN "checkout_token_hash" TEXT,
ADD COLUMN "checkout_token_expires_at" TIMESTAMP(3),
ADD COLUMN "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "billing_payments" (
    "id" TEXT NOT NULL,
    "tran_id" TEXT NOT NULL,
    "clinic_id" TEXT NOT NULL,
    "subscription_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "amount_bdt" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BDT',
    "status" "BillingPaymentStatus" NOT NULL DEFAULT 'INITIATED',
    "gateway" TEXT NOT NULL DEFAULT 'SSLCOMMERZ',
    "session_key" TEXT,
    "gateway_page_url" TEXT,
    "val_id" TEXT,
    "bank_tran_id" TEXT,
    "card_type" TEXT,
    "risk_level" INTEGER,
    "failure_reason" TEXT,
    "return_target" TEXT NOT NULL DEFAULT 'store',
    "paid_at" TIMESTAMP(3),
    "raw_init" JSONB,
    "raw_validate" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_invoices" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "clinic_id" TEXT NOT NULL,
    "subscription_id" TEXT NOT NULL,
    "payment_id" TEXT,
    "plan_name" TEXT NOT NULL,
    "amount_bdt" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BDT',
    "status" "BillingInvoiceStatus" NOT NULL DEFAULT 'ISSUED',
    "period_start" TIMESTAMP(3),
    "period_end" TIMESTAMP(3),
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "billing_payments_tran_id_key" ON "billing_payments"("tran_id");

-- CreateIndex
CREATE INDEX "billing_payments_clinic_id_created_at_idx" ON "billing_payments"("clinic_id", "created_at");

-- CreateIndex
CREATE INDEX "billing_payments_subscription_id_status_idx" ON "billing_payments"("subscription_id", "status");

-- CreateIndex
CREATE INDEX "billing_payments_status_created_at_idx" ON "billing_payments"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "billing_invoices_number_key" ON "billing_invoices"("number");

-- CreateIndex
CREATE UNIQUE INDEX "billing_invoices_payment_id_key" ON "billing_invoices"("payment_id");

-- CreateIndex
CREATE INDEX "billing_invoices_clinic_id_issued_at_idx" ON "billing_invoices"("clinic_id", "issued_at");

-- AddForeignKey
ALTER TABLE "billing_payments" ADD CONSTRAINT "billing_payments_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_payments" ADD CONSTRAINT "billing_payments_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_payments" ADD CONSTRAINT "billing_payments_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "billing_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
