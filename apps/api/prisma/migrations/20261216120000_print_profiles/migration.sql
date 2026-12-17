-- Print profiles (P-03/P-04). Generated with `prisma migrate diff`; the trigram
-- index drops it also emitted were removed (those indexes live in raw SQL).

-- CreateTable
CREATE TABLE "print_profiles" (
    "id" TEXT NOT NULL,
    "chamber_id" TEXT NOT NULL,
    "doctor_id" TEXT,
    "name" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "config" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "print_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "print_profiles_chamber_id_idx" ON "print_profiles"("chamber_id");

-- CreateIndex
CREATE INDEX "print_profiles_doctor_id_idx" ON "print_profiles"("doctor_id");

-- AddForeignKey
ALTER TABLE "print_profiles" ADD CONSTRAINT "print_profiles_chamber_id_fkey" FOREIGN KEY ("chamber_id") REFERENCES "chambers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "print_profiles" ADD CONSTRAINT "print_profiles_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

