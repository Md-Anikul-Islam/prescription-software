-- CreateTable
CREATE TABLE "anatomy_meshes" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "file_path" TEXT NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "vertex_count" INTEGER NOT NULL,
    "triangle_count" INTEGER NOT NULL,
    "centroid_x" DOUBLE PRECISION NOT NULL,
    "centroid_y" DOUBLE PRECISION NOT NULL,
    "centroid_z" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "anatomy_meshes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anatomy_structures" (
    "id" TEXT NOT NULL,
    "tree" TEXT NOT NULL,
    "concept_id" TEXT NOT NULL,
    "representation_id" TEXT,
    "name" TEXT NOT NULL,
    "system" TEXT NOT NULL,
    "element_ids" TEXT[],
    "kits" TEXT[],
    "license" TEXT NOT NULL DEFAULT 'CC BY 4.0',
    "attribution" TEXT NOT NULL,

    CONSTRAINT "anatomy_structures_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "anatomy_structures_name_idx" ON "anatomy_structures"("name");

-- CreateIndex
CREATE INDEX "anatomy_structures_system_idx" ON "anatomy_structures"("system");

-- CreateIndex
CREATE INDEX "anatomy_structures_tree_idx" ON "anatomy_structures"("tree");
