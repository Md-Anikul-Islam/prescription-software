-- A permanent number for every patient, given in the order they were registered.
CREATE SEQUENCE "patients_patient_no_seq" AS INTEGER;
ALTER TABLE "patients" ADD COLUMN "patient_no" INTEGER;
UPDATE "patients" p SET "patient_no" = n.no
  FROM (SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS no FROM "patients") n
  WHERE n."id" = p."id";
SELECT setval('patients_patient_no_seq', (SELECT COALESCE(max("patient_no"), 0) + 1 FROM "patients"), false);
ALTER TABLE "patients" ALTER COLUMN "patient_no" SET DEFAULT nextval('patients_patient_no_seq');
ALTER TABLE "patients" ALTER COLUMN "patient_no" SET NOT NULL;
ALTER SEQUENCE "patients_patient_no_seq" OWNED BY "patients"."patient_no";
CREATE UNIQUE INDEX "patients_patient_no_key" ON "patients"("patient_no");

-- Files kept with a patient. The bytes are on disk.
CREATE TABLE "patient_attachments" (
    "id" TEXT NOT NULL,
    "patient_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'other',
    "file_name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "uploaded_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "patient_attachments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "patient_attachments_storage_key_key" ON "patient_attachments"("storage_key");
CREATE INDEX "patient_attachments_patient_id_created_at_idx" ON "patient_attachments"("patient_id", "created_at");
ALTER TABLE "patient_attachments" ADD CONSTRAINT "patient_attachments_patient_id_fkey"
  FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "patient_attachments" ADD CONSTRAINT "patient_attachments_uploaded_by_id_fkey"
  FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Certificates written for a patient, and each doctor's own wording per type.
CREATE TABLE "patient_certificates" (
    "id" TEXT NOT NULL,
    "patient_id" TEXT NOT NULL,
    "doctor_id" TEXT NOT NULL,
    "chamber_id" TEXT,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "issued_on" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "patient_certificates_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "patient_certificates_patient_id_doctor_id_issued_on_idx" ON "patient_certificates"("patient_id", "doctor_id", "issued_on");
ALTER TABLE "patient_certificates" ADD CONSTRAINT "patient_certificates_patient_id_fkey"
  FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "patient_certificates" ADD CONSTRAINT "patient_certificates_doctor_id_fkey"
  FOREIGN KEY ("doctor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "patient_certificates" ADD CONSTRAINT "patient_certificates_chamber_id_fkey"
  FOREIGN KEY ("chamber_id") REFERENCES "chambers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "certificate_templates" (
    "doctor_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "certificate_templates_pkey" PRIMARY KEY ("doctor_id", "type")
);
ALTER TABLE "certificate_templates" ADD CONSTRAINT "certificate_templates_doctor_id_fkey"
  FOREIGN KEY ("doctor_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
