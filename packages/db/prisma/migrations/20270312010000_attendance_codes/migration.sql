-- 15/12/2026: ký hiệu chấm công của công ty (W, W/2, N, N/2, NO, NOP, NOPN, BT, T, OFF, PH, AL, CL, LL, SL, WL, FL, ML, PL, UP)
-- Danh mục ở packages/shared/src/attendance-codes.ts. Ô bảng công lưu nguyên ký hiệu để in lại đúng bảng công công ty.
ALTER TABLE "attendance" ADD COLUMN "code" TEXT;
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_code_chk"
  CHECK ("code" IS NULL OR "code" IN ('W','W/2','N','N/2','NO','NOP','NOPN','BT','T','OFF','PH','AL','CL','LL','SL','WL','FL','ML','PL','UP'));

-- Loại nghỉ còn thiếu so với ký hiệu công ty (đã có AL, PL, SL, ML, UL, HOL, CL)
INSERT INTO "leave_types" ("code", "name", "paid", "annual_quota") VALUES
  ('LL', 'Nghỉ bù không nghỉ tuần', true, NULL),
  ('WL', 'Nghỉ cưới (3 ngày có lương)', true, NULL),
  ('FL', 'Nghỉ tang (có lương)', true, NULL),
  ('PAT', 'Nghỉ khi vợ sinh con (BHXH chi trả)', false, NULL)
ON CONFLICT ("code") DO NOTHING;

-- Mã ca theo ký hiệu công ty cho mọi cơ sở. Giờ là giờ mẫu, sửa ở Nhân sự > Ca làm việc.
INSERT INTO "shifts" ("id", "code", "property_id", "name", "start_time", "end_time", "break_minutes", "work_days")
SELECT gen_random_uuid(), s.code, p.id, s.name, s.st, s.et, s.br, s.wd
FROM "properties" p
CROSS JOIN (VALUES
  ('W', 'Làm việc đủ ngày (W)', '08:00', '17:00', 60, 1.0),
  ('W/2', 'Làm việc nửa ngày (W/2)', '08:00', '12:00', 0, 0.5),
  ('N', 'Ca đêm (N)', '22:00', '06:00', 30, 1.0),
  ('N/2', 'Nửa ca đêm (N/2)', '22:00', '02:00', 0, 0.5)
) AS s(code, name, st, et, br, wd)
ON CONFLICT ("property_id", "code") DO NOTHING;
