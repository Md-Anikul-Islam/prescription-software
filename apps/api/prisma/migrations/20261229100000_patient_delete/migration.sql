-- A deleted patient is hidden everywhere; the row stays because prescriptions, visits and payments point to it.
ALTER TABLE "patients" ADD COLUMN "deleted_at" TIMESTAMP(3);
