-- AlterTable
ALTER TABLE "spa_resources" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'ROOM';

-- AlterTable
ALTER TABLE "spa_services" ADD COLUMN     "resource_kind" TEXT NOT NULL DEFAULT 'ROOM';

