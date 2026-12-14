-- 15/12/2026: ký hiệu chấm công của công ty (theo chú thích bảng chấm công "Chấm công T11") + cột ký hiệu trên chấm công
CREATE TABLE "attendance_codes" (
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "name_en" TEXT,
  "kind" TEXT NOT NULL,
  "status" "AttendanceStatus" NOT NULL,
  "work_days" DECIMAL(3,1) NOT NULL DEFAULT 0,
  "paid" BOOLEAN NOT NULL DEFAULT false,
  "pay_rate_pct" INTEGER NOT NULL DEFAULT 100,
  "night" BOOLEAN NOT NULL DEFAULT false,
  "leave_type_code" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "attendance_codes_pkey" PRIMARY KEY ("code"),
  CONSTRAINT "attendance_codes_kind_chk" CHECK ("kind" IN ('WORK', 'OFF', 'HOLIDAY', 'LEAVE')),
  CONSTRAINT "attendance_codes_values_chk" CHECK ("work_days" >= 0 AND "work_days" <= 2 AND "pay_rate_pct" BETWEEN 0 AND 500 AND "code" ~ '^[A-Z0-9/+]{1,8}$')
);

ALTER TABLE "attendance" ADD COLUMN "code" TEXT;
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_code_fkey" FOREIGN KEY ("code") REFERENCES "attendance_codes"("code") ON UPDATE CASCADE ON DELETE RESTRICT;
CREATE INDEX "attendance_code_idx" ON "attendance"("code");

-- Hệ số lương theo Bộ luật Lao động 2019 Điều 97, 98: ngày nghỉ tuần ≥ 200%, ngày lễ ≥ 300%, làm đêm thêm ≥ 30%,
-- làm đêm ngày lễ 300% + 30% + 20% × 300% = 390%. Cưới, tang có lương theo Điều 115; ốm, thai sản, làm cha do BHXH chi trả.
INSERT INTO "attendance_codes" ("code", "name", "name_en", "kind", "status", "work_days", "paid", "pay_rate_pct", "night", "leave_type_code", "sort_order") VALUES
  ('W',    'Làm việc đủ ngày',                 'Working day',                       'WORK',    'PRESENT', 1,   false, 100, false, NULL, 10),
  ('W/2',  'Làm việc nửa ngày',                'Half working day',                  'WORK',    'PRESENT', 0.5, false, 100, false, NULL, 20),
  ('N',    'Làm việc ca đêm',                  'Night working day',                 'WORK',    'PRESENT', 1,   false, 130, true,  NULL, 30),
  ('N/2',  'Làm việc nửa ca đêm',              'Half night working day',            'WORK',    'PRESENT', 0.5, false, 130, true,  NULL, 40),
  ('NO',   'Không nghỉ tuần (đi làm ngày nghỉ tuần)', 'No off',                     'WORK',    'PRESENT', 1,   false, 200, false, NULL, 50),
  ('NOP',  'Không nghỉ lễ (đi làm ngày lễ)',   'No off public holiday',             'WORK',    'PRESENT', 1,   false, 300, false, NULL, 60),
  ('NOPN', 'Không nghỉ lễ, làm ca đêm',        'No off public holiday, night',      'WORK',    'PRESENT', 1,   false, 390, true,  NULL, 70),
  ('T',    'Đào tạo',                          'Training',                          'WORK',    'PRESENT', 1,   false, 100, false, NULL, 80),
  ('BT',   'Công tác',                         'Business trip',                     'WORK',    'PRESENT', 1,   false, 100, false, NULL, 90),
  ('OFF',  'Nghỉ tuần',                        'Day off',                           'OFF',     'OFF',     0,   false, 0,   false, NULL, 100),
  ('PH',   'Nghỉ lễ (có lương)',               'Public holiday',                    'HOLIDAY', 'OFF',     0,   true,  100, false, 'HOL', 110),
  ('AL',   'Nghỉ phép năm',                    'Annual leave',                      'LEAVE',   'LEAVE',   0,   true,  100, false, 'AL',  120),
  ('CL',   'Nghỉ bù lễ',                       'Compensation leave',                'LEAVE',   'LEAVE',   0,   true,  100, false, 'CL',  130),
  ('LL',   'Nghỉ bù không nghỉ tuần',          'Leave in lieu',                     'LEAVE',   'LEAVE',   0,   true,  100, false, 'CL',  140),
  ('WL',   'Nghỉ cưới',                        'Wedding leave',                     'LEAVE',   'LEAVE',   0,   true,  100, false, 'PL',  150),
  ('FL',   'Nghỉ tang',                        'Funeral leave',                     'LEAVE',   'LEAVE',   0,   true,  100, false, 'PL',  160),
  ('SL',   'Nghỉ ốm (BHXH chi trả)',           'Sick leave',                        'LEAVE',   'LEAVE',   0,   false, 0,   false, 'SL',  170),
  ('ML',   'Nghỉ thai sản (BHXH chi trả)',     'Maternity leave',                   'LEAVE',   'LEAVE',   0,   false, 0,   false, 'ML',  180),
  ('PL',   'Nghỉ làm cha, vợ sinh con (BHXH chi trả)', 'Paternity leave',          'LEAVE',   'LEAVE',   0,   false, 0,   false, NULL,  190),
  ('UP',   'Nghỉ không lương',                 'Unpaid leave',                      'LEAVE',   'LEAVE',   0,   false, 0,   false, 'UL',  200);
