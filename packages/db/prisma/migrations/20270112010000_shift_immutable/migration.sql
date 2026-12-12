-- Ca thu ngân đã đóng là biên bản bàn giao: không sửa, không xoá (kể cả bằng SQL trực tiếp từ ứng dụng)
CREATE OR REPLACE FUNCTION cashier_shift_closed_guard() RETURNS trigger AS $$
BEGIN
  IF OLD.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'SHIFT_CLOSED: Ca thu ngân đã đóng, không sửa hoặc xoá được biên bản bàn giao';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS cashier_shifts_closed ON cashier_shifts;
CREATE TRIGGER cashier_shifts_closed BEFORE UPDATE OR DELETE ON cashier_shifts
  FOR EACH ROW EXECUTE FUNCTION cashier_shift_closed_guard();
