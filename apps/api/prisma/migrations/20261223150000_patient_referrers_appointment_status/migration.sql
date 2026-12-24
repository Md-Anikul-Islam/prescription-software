-- Patients: several referrers, and a home chamber staff can change.
ALTER TABLE "patients" ADD COLUMN "referred_by" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "patients" ADD COLUMN "chamber_id" TEXT;
ALTER TABLE "patients" ADD CONSTRAINT "patients_chamber_id_fkey"
  FOREIGN KEY ("chamber_id") REFERENCES "chambers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "patients_chamber_id_idx" ON "patients"("chamber_id");

-- Home chamber for existing patients: where they last queued, else last prescribed.
UPDATE "patients" p SET "chamber_id" = q."chamber_id"
FROM (
  SELECT DISTINCT ON ("patient_id") "patient_id", "chamber_id"
  FROM "queue_items" ORDER BY "patient_id", "created_at" DESC
) q
WHERE q."patient_id" = p."id" AND p."chamber_id" IS NULL;

UPDATE "patients" p SET "chamber_id" = r."chamber_id"
FROM (
  SELECT DISTINCT ON ("patient_id") "patient_id", "chamber_id"
  FROM "prescriptions" WHERE "chamber_id" IS NOT NULL ORDER BY "patient_id", "created_at" DESC
) r
WHERE r."patient_id" = p."id" AND p."chamber_id" IS NULL;

-- Appointments: discount, and the new statuses.
ALTER TABLE "appointments" ADD COLUMN "discount_bdt" INTEGER;
ALTER TABLE "appointments" ALTER COLUMN "status" SET DEFAULT 'confirmed';
UPDATE "appointments" SET "status" = 'confirmed' WHERE "status" = 'booked';
UPDATE "appointments" SET "status" = 'completed' WHERE "status" = 'done';
