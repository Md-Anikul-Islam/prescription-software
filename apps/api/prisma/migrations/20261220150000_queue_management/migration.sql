-- Queue order, visit type and calls.
ALTER TABLE "queue_items" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 1000000;
ALTER TABLE "queue_items" ADD COLUMN "visit_type" TEXT;
ALTER TABLE "queue_items" ADD COLUMN "called_at" TIMESTAMP(3);
ALTER TABLE "queue_items" ADD COLUMN "call_count" INTEGER NOT NULL DEFAULT 0;

-- Waiting-room screen and voice, one per chamber.
CREATE TABLE "queue_setups" (
    "chamber_id" TEXT NOT NULL,
    "screen_key" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "queue_setups_pkey" PRIMARY KEY ("chamber_id")
);

CREATE UNIQUE INDEX "queue_setups_screen_key_key" ON "queue_setups"("screen_key");
ALTER TABLE "queue_setups" ADD CONSTRAINT "queue_setups_chamber_id_fkey" FOREIGN KEY ("chamber_id") REFERENCES "chambers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
