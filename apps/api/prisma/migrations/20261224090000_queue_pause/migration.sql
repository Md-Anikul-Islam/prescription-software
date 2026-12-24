-- Announcements that pause visits, shown on the waiting-room screen.
CREATE TABLE "queue_pauses" (
    "chamber_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "text_bn" TEXT NOT NULL DEFAULT '',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "until" TIMESTAMP(3),
    "speak" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "queue_pauses_pkey" PRIMARY KEY ("chamber_id")
);

ALTER TABLE "queue_pauses" ADD CONSTRAINT "queue_pauses_chamber_id_fkey"
  FOREIGN KEY ("chamber_id") REFERENCES "chambers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
