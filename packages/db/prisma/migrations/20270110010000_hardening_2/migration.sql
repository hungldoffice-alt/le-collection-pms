-- Gia cố đợt 2 (chỉ thêm, không đổi dữ liệu cũ)

-- 1. Phiên đăng nhập: đổi / đặt lại mật khẩu hoặc khoá tài khoản thì token cũ hết hiệu lực.
--    Token cũ không mang tv được coi là 0, khớp mặc định nên không ai bị đăng xuất khi nâng cấp.
ALTER TABLE "users" ADD COLUMN "token_version" INTEGER NOT NULL DEFAULT 0;

-- 2. Nhật ký: phân biệt nhân viên và trợ lý AI (MCP)
ALTER TABLE "audit_logs" ADD COLUMN "actor_type" TEXT NOT NULL DEFAULT 'HUMAN';

-- 3. Chỉ mục cho danh sách đặt phòng / khách đến, đi theo cơ sở và trạng thái
CREATE INDEX "reservations_property_id_status_check_in_check_out_idx" ON "reservations"("property_id", "status", "check_in", "check_out");

-- 4. Sau Night Audit, dòng folio và khoản thu đã chốt (night_audit_id có giá trị) không sửa, không xoá được ở mức CSDL.
--    Sửa sai sau khi chốt: ghi dòng ADJUSTMENT / huỷ bằng dòng đảo ở ngày kinh doanh đang mở (đã làm trong ứng dụng).
--    Cho phép duy nhất: Night Audit gắn night_audit_id cho dòng chưa chốt (OLD.night_audit_id IS NULL).
CREATE FUNCTION folio_locked_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.night_audit_id IS NOT NULL THEN
    RAISE EXCEPTION 'FOLIO_LOCKED: dòng đã chốt sổ Night Audit, không sửa, không xoá được; hãy ghi điều chỉnh ở ngày kinh doanh hiện tại' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER folio_lines_locked BEFORE UPDATE OR DELETE ON "folio_lines" FOR EACH ROW EXECUTE FUNCTION folio_locked_guard();
CREATE TRIGGER payments_locked BEFORE UPDATE OR DELETE ON "payments" FOR EACH ROW EXECUTE FUNCTION folio_locked_guard();
