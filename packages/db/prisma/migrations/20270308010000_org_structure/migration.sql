-- Cơ cấu tổ chức nhân sự (14/12/2026): khối văn phòng điều hành + 3 cấp tại cơ sở
CREATE TYPE "OrgUnit" AS ENUM ('HQ', 'PROPERTY');
CREATE TYPE "OrgLevel" AS ENUM ('EXECUTIVE', 'MANAGER', 'HEAD', 'STAFF');

ALTER TABLE "employees"
  ADD COLUMN "org_unit" "OrgUnit" NOT NULL DEFAULT 'PROPERTY',
  ADD COLUMN "org_level" "OrgLevel" NOT NULL DEFAULT 'STAFF';

CREATE INDEX "employees_org_unit_department_idx" ON "employees"("org_unit", "department");

-- Nhân viên hiện có: giữ nguyên bộ phận và chức danh, chỉ đoán cấp từ chức danh (cùng quy tắc inferLevel trong packages/shared).
-- Ghi cả chữ hoa đầu từ vì lower() với chữ có dấu phụ thuộc locale của máy chủ.
UPDATE "employees" SET "org_level" = 'HEAD'
  WHERE "position" ~* '(trưởng|Trưởng|phó|Phó|phụ trách|Phụ trách|giám sát|Giám sát|supervisor|head|chief|leader)';
UPDATE "employees" SET "org_level" = 'MANAGER'
  WHERE "position" ~* '(quản lý|Quản lý|giám đốc|Giám đốc|\mgm\M|general manager|manager)'
    AND "position" !~* '(phó|Phó|trợ lý|Trợ lý|assistant)';
