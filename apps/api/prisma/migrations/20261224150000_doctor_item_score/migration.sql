-- A doctor's own score per item: each use adds 1 and the total halves for every
-- 60 days without use (src/doctor-items/item-score.ts). Ranks suggestions and
-- medicine search.
ALTER TABLE "doctor_items"
  ADD COLUMN "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "score_at" TIMESTAMP(3);

-- Starts from today's use counts, fading from the last use.
UPDATE "doctor_items"
   SET "score" = "use_count", "score_at" = COALESCE("last_used_at", "created_at")
 WHERE "use_count" > 0;
