-- Remove clinic cash ledger (receipts + doctor revenue share)
DROP TABLE IF EXISTS "clinic_receipts";
ALTER TABLE "users" DROP COLUMN IF EXISTS "revenue_share_percent";
