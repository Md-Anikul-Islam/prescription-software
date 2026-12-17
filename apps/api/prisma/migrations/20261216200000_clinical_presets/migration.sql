-- Platform presets for the prescription editor sections (FEATURE_PLAN §11.1).
CREATE TABLE "clinical_terms" (
    "id" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "specialty" TEXT NOT NULL DEFAULT '',
    "label" TEXT NOT NULL,
    "label_key" TEXT NOT NULL,
    "label_bn" TEXT,
    "code" TEXT,
    "sub_type" TEXT,
    "meta" JSONB,
    "score" INTEGER NOT NULL DEFAULT 0,
    "external_id" TEXT,
    "source" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "clinical_terms_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "clinical_terms_section_specialty_label_key_key" ON "clinical_terms"("section", "specialty", "label_key");
CREATE INDEX "clinical_terms_section_specialty_idx" ON "clinical_terms"("section", "specialty");
CREATE INDEX "clinical_terms_updated_at_idx" ON "clinical_terms"("updated_at");

CREATE TABLE "preset_groups" (
    "id" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "specialty" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 0,
    "external_id" TEXT,
    "source" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "preset_groups_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "preset_groups_section_specialty_name_key_key" ON "preset_groups"("section", "specialty", "name_key");
CREATE INDEX "preset_groups_updated_at_idx" ON "preset_groups"("updated_at");
