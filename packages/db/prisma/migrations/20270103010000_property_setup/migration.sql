-- Thêm cơ sở mới cho chuỗi: loại Nhà hàng, Căn hộ; trạng thái vòng đời cơ sở; tên ngắn
ALTER TYPE "PropertyKind" ADD VALUE IF NOT EXISTS 'RESTAURANT';
ALTER TYPE "PropertyKind" ADD VALUE IF NOT EXISTS 'APARTMENT';

CREATE TYPE "PropertyStatus" AS ENUM ('SETUP', 'ACTIVE', 'SUSPENDED', 'CLOSED');

ALTER TABLE "properties"
  ADD COLUMN "status" "PropertyStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "short_name" TEXT,
  ADD COLUMN "opened_on" DATE,
  ADD COLUMN "closed_on" DATE;
