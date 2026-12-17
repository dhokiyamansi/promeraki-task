-- CreateEnum
CREATE TYPE "PartType" AS ENUM ('RAW', 'ASSEMBLED');

-- CreateTable
CREATE TABLE "parts" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "PartType" NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "parts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "part_components" (
    "assembly_id" TEXT NOT NULL,
    "component_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "part_components_pkey" PRIMARY KEY ("assembly_id","component_id")
);

-- CreateTable
CREATE TABLE "part_id_sequences" (
    "prefix" TEXT NOT NULL,
    "last_value" INTEGER NOT NULL,

    CONSTRAINT "part_id_sequences_pkey" PRIMARY KEY ("prefix")
);

-- CreateIndex
CREATE INDEX "part_components_component_id_idx" ON "part_components"("component_id");

-- AddForeignKey
ALTER TABLE "part_components" ADD CONSTRAINT "part_components_assembly_id_fkey" FOREIGN KEY ("assembly_id") REFERENCES "parts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_components" ADD CONSTRAINT "part_components_component_id_fkey" FOREIGN KEY ("component_id") REFERENCES "parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: Prisma cannot express CHECK constraints in the schema.
-- Stock can never go negative, even if application code has a bug.
ALTER TABLE "parts" ADD CONSTRAINT "parts_quantity_non_negative" CHECK ("quantity" >= 0);

-- A recipe line must need at least one unit.
ALTER TABLE "part_components" ADD CONSTRAINT "part_components_quantity_positive" CHECK ("quantity" > 0);

-- A part can never be its own constituent (the simplest cycle, A -> A).
ALTER TABLE "part_components" ADD CONSTRAINT "part_components_not_self" CHECK ("assembly_id" <> "component_id");
