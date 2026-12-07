-- CreateEnum
CREATE TYPE "AllotmentKind" AS ENUM ('SOFT', 'HARD');

-- AlterTable
ALTER TABLE "sales_contracts" ADD COLUMN     "allotment_kind" "AllotmentKind" NOT NULL DEFAULT 'SOFT';

