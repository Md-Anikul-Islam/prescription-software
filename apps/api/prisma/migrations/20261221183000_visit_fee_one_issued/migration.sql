-- One issued visit-fee invoice per queue visit. Later duplicates are voided,
-- keeping the earliest paid receipt.

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (PARTITION BY queue_item_id ORDER BY paid_at ASC, id ASC) AS n
  FROM visit_fee_receipts
  WHERE status = 'ISSUED' AND queue_item_id IS NOT NULL
)
UPDATE visit_fee_receipts AS r
SET
  status = 'VOID',
  void_reason = 'Duplicate issued receipt for the same visit',
  updated_at = CURRENT_TIMESTAMP
FROM ranked
WHERE r.id = ranked.id AND ranked.n > 1;

CREATE UNIQUE INDEX IF NOT EXISTS "visit_fee_receipts_issued_queue_item_key"
ON "visit_fee_receipts" ("queue_item_id")
WHERE status = 'ISSUED' AND queue_item_id IS NOT NULL;
