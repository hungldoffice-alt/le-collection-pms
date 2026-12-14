-- Quyền mới HR.EMPLOYEE.PII: xem đầy đủ CCCD, MST, BHXH, số tài khoản, địa chỉ nhân viên.
-- Chức danh nhân sự đang có (vai trò HR và quyền HR.EMPLOYEE) được cấp sẵn để không mất việc đang làm;
-- Quản lý, Kế toán không qua chức danh nhân sự từ nay chỉ thấy 4 số cuối.
UPDATE "positions"
SET "perms" = array_append("perms", 'HR.EMPLOYEE.PII'), "updated_at" = now(), "updated_by" = 'migration:employee_pii_perm'
WHERE 'HR'::"Role" = ANY("roles")
  AND 'HR.EMPLOYEE' = ANY("perms")
  AND NOT ('HR.EMPLOYEE.PII' = ANY("perms"));
