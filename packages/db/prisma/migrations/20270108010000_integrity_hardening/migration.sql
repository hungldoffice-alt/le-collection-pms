-- Gia cố toàn vẹn dữ liệu (rà soát bảo mật 12/2026)
-- Đã có từ trước, không làm lại: room_nights UNIQUE(room_id, night) chống trùng phòng theo đêm; gl_immutable chặn sửa, xoá sổ cái;
-- bank_transactions UNIQUE(provider, provider_txn_id) chống ghi trùng webhook; einvoices UNIQUE(template, symbol, number).

-- 1. Sổ cái: chứng từ phải cân Nợ = Có, ít nhất 2 dòng, và tổng phát sinh > 0.
-- (gl_lines_amount_chk đã buộc mỗi dòng đúng một bên > 0; điều kiện tổng > 0 ghi tường minh để không phụ thuộc ràng buộc đó)
CREATE OR REPLACE FUNCTION gl_entry_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE dr numeric; cr numeric; n int;
BEGIN
  SELECT coalesce(sum(debit), 0), coalesce(sum(credit), 0), count(*) INTO dr, cr, n FROM gl_lines WHERE entry_id = NEW.entry_id;
  IF n < 2 OR dr <> cr OR dr <= 0 THEN
    RAISE EXCEPTION 'GL_UNBALANCED: chứng từ không cân hoặc bằng 0 (Nợ %, Có %, % dòng)', dr, cr, n USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $$;

-- 2. Hoá đơn điện tử: một hoá đơn gốc chỉ bị thay thế một lần (bản thay thế lỗi FAILED được làm lại)
CREATE UNIQUE INDEX "einvoices_one_replacement" ON "einvoices"("related_id") WHERE "kind" = 'REPLACEMENT' AND "status" <> 'FAILED';
