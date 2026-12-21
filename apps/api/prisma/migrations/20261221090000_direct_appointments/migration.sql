-- Appointments booked directly, not from a prescription: from_day stays null.
ALTER TABLE "appointments" ALTER COLUMN "from_day" DROP NOT NULL;
ALTER TABLE "appointments" ADD COLUMN "time" TEXT;
ALTER TABLE "appointments" ADD COLUMN "visit_type" TEXT;
ALTER TABLE "appointments" ADD COLUMN "note" TEXT;
