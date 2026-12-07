/*
  Warnings:

  - The `fundTag` column on the `Cause` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - Changed the type of `fundTag` on the `DonationLineItem` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.

*/
-- AlterTable: convert enum → TEXT in place (preserves data)
ALTER TABLE "Cause"
  ALTER COLUMN "fundTag" TYPE TEXT USING "fundTag"::text;

-- Ensure NOT NULL + default remain intact
ALTER TABLE "Cause"
  ALTER COLUMN "fundTag" SET NOT NULL,
  ALTER COLUMN "fundTag" SET DEFAULT 'GENERAL';

-- AlterTable: convert enum → TEXT in place (preserves data)
ALTER TABLE "DonationLineItem"
  ALTER COLUMN "fundTag" TYPE TEXT USING "fundTag"::text;

-- Ensure NOT NULL remains intact
ALTER TABLE "DonationLineItem"
  ALTER COLUMN "fundTag" SET NOT NULL;

-- Drop the old enum type once no columns reference it
DROP TYPE IF EXISTS "FundTag";

-- CreateTable
CREATE TABLE "FundTagConfig" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "showInNav" BOOLEAN NOT NULL DEFAULT false,
    "navHref" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isZakatRingFenced" BOOLEAN NOT NULL DEFAULT false,
    "requiresRitualProof" BOOLEAN NOT NULL DEFAULT false,
    "defaultFcraPurposeCode" TEXT,
    "badgeColor" TEXT NOT NULL DEFAULT '#14532D',
    "isSystemLocked" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FundTagConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FundTagConfig_code_key" ON "FundTagConfig"("code");

-- CreateIndex
CREATE UNIQUE INDEX "FundTagConfig_slug_key" ON "FundTagConfig"("slug");

-- CreateIndex
CREATE INDEX "Cause_fundTag_category_idx" ON "Cause"("fundTag", "category");

-- CreateIndex
CREATE INDEX "DonationLineItem_causeId_fundTag_idx" ON "DonationLineItem"("causeId", "fundTag");