-- Company staff roles sit beside clinic ADMIN. Journey status does not lock clinic login.
ALTER TYPE "Role" ADD VALUE 'SALES';
ALTER TYPE "Role" ADD VALUE 'AGENT';
ALTER TYPE "Role" ADD VALUE 'CALL_CENTER';
ALTER TYPE "Role" ADD VALUE 'SUPPORT';
ALTER TYPE "Role" ADD VALUE 'ANALYTICS';
ALTER TYPE "Role" ADD VALUE 'BILLING';

CREATE TYPE "CompanyJourneyStatus" AS ENUM ('LEAD', 'DEMO', 'TRIAL', 'CONFIRMED', 'REGULAR', 'IRREGULAR', 'CHURNED', 'WON_BACK');
CREATE TYPE "CompanyLeadSource" AS ENUM ('SALES', 'AGENT', 'STORE');
CREATE TYPE "CompanyTicketStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED');

ALTER TABLE "users" ADD COLUMN "company_manager" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "referral_code" TEXT;
CREATE UNIQUE INDEX "users_referral_code_key" ON "users"("referral_code");

CREATE TABLE "company_doctors" (
    "id" TEXT NOT NULL,
    "doctor_name" TEXT NOT NULL,
    "clinic_name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "clinic_id" TEXT,
    "status" "CompanyJourneyStatus" NOT NULL DEFAULT 'LEAD',
    "source" "CompanyLeadSource" NOT NULL DEFAULT 'SALES',
    "owner_id" TEXT,
    "referral_code" TEXT,
    "next_action" TEXT,
    "follow_up_at" TIMESTAMP(3),
    "trial_started_at" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    "churn_reason" TEXT,
    "commission_bdt" INTEGER NOT NULL DEFAULT 0,
    "commission_paid" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_doctors_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_calls" (
    "id" TEXT NOT NULL,
    "doctor_id" TEXT NOT NULL,
    "staff_id" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "note" TEXT,
    "follow_up_at" TIMESTAMP(3),
    "called_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_calls_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_tickets" (
    "id" TEXT NOT NULL,
    "doctor_id" TEXT,
    "subject" TEXT NOT NULL,
    "detail" TEXT,
    "status" "CompanyTicketStatus" NOT NULL DEFAULT 'OPEN',
    "opened_by_id" TEXT NOT NULL,
    "assigned_to_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_tickets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_ticket_notes" (
    "id" TEXT NOT NULL,
    "ticket_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_ticket_notes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "company_doctors_status_follow_up_at_idx" ON "company_doctors"("status", "follow_up_at");
CREATE INDEX "company_doctors_owner_id_idx" ON "company_doctors"("owner_id");
CREATE INDEX "company_doctors_clinic_id_idx" ON "company_doctors"("clinic_id");
CREATE INDEX "company_calls_doctor_id_called_at_idx" ON "company_calls"("doctor_id", "called_at");
CREATE INDEX "company_calls_staff_id_called_at_idx" ON "company_calls"("staff_id", "called_at");
CREATE INDEX "company_tickets_status_created_at_idx" ON "company_tickets"("status", "created_at");
CREATE INDEX "company_ticket_notes_ticket_id_created_at_idx" ON "company_ticket_notes"("ticket_id", "created_at");

ALTER TABLE "company_doctors" ADD CONSTRAINT "company_doctors_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "company_doctors" ADD CONSTRAINT "company_doctors_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "company_calls" ADD CONSTRAINT "company_calls_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "company_doctors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_calls" ADD CONSTRAINT "company_calls_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_tickets" ADD CONSTRAINT "company_tickets_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "company_doctors"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "company_tickets" ADD CONSTRAINT "company_tickets_opened_by_id_fkey" FOREIGN KEY ("opened_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "company_tickets" ADD CONSTRAINT "company_tickets_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "company_ticket_notes" ADD CONSTRAINT "company_ticket_notes_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "company_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_ticket_notes" ADD CONSTRAINT "company_ticket_notes_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
