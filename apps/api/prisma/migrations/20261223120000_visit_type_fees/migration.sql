-- Visit fee per visit type (new | followup | report). fee_bdt stays the new-patient fee.
ALTER TABLE "chambers" ADD COLUMN "fee_followup_bdt" INTEGER;
ALTER TABLE "chambers" ADD COLUMN "fee_report_bdt" INTEGER;
-- The fee agreed when the appointment was booked.
ALTER TABLE "appointments" ADD COLUMN "fee_bdt" INTEGER;
