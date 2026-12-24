-- "arrived" is replaced by "room_in" (with the doctor now), set when the queue brings the patient in.
UPDATE "appointments" SET "status" = 'confirmed' WHERE "status" = 'arrived';
