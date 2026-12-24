-- One open direct appointment per doctor + patient + day, for the renamed statuses.
-- The old index only covered 'booked', which no longer exists.
DROP INDEX IF EXISTS "appointments_direct_booked_day_key";

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (PARTITION BY doctor_id, patient_id, date ORDER BY created_at ASC, id ASC) AS n
  FROM appointments
  WHERE status IN ('confirmed', 'room_in') AND from_day IS NULL
)
UPDATE appointments AS a
SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
FROM ranked
WHERE a.id = ranked.id AND ranked.n > 1;

CREATE UNIQUE INDEX IF NOT EXISTS "appointments_direct_open_day_key"
ON "appointments" ("doctor_id", "patient_id", "date")
WHERE status IN ('confirmed', 'room_in') AND from_day IS NULL;
