-- Admin pin / boost of one doctor's suggestions (M-05). Admin-owned; an update bumps rev so it reaches the doctor on the next pull.
ALTER TABLE "doctor_items" ADD COLUMN "admin_adjust" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "doctor_items" ADD COLUMN "pinned" BOOLEAN NOT NULL DEFAULT false;
