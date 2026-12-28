-- One row per chamber. All chambers used to share one JSON row, so two saves at once could lose one.
CREATE TABLE "assistant_presence" (
    "chamber_id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "present" BOOLEAN NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_presence_pkey" PRIMARY KEY ("chamber_id")
);

ALTER TABLE "assistant_presence" ADD CONSTRAINT "assistant_presence_chamber_id_fkey" FOREIGN KEY ("chamber_id") REFERENCES "chambers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Keep what was set today.
INSERT INTO "assistant_presence" ("chamber_id", "date", "present")
SELECT c."id", e.value->>'date', (e.value->>'present')::boolean
FROM "org_settings" s
CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(s."value") = 'object' THEN s."value" ELSE '{}'::jsonb END) AS e
JOIN "chambers" c ON c."id" = e.key
WHERE s."key" = 'clinic.assistantPresence.v1'
  AND jsonb_typeof(e.value->'date') = 'string'
  AND jsonb_typeof(e.value->'present') = 'boolean';
