-- Phase 38 + 39: phiếu quà tặng không âm / không vượt mệnh giá; vai trò kiểm toán độc lập; chuỗi băm nhật ký.

-- 1. Vai trò chỉ đọc cho kiểm toán độc lập / cơ quan thuế
ALTER TYPE "Role" ADD VALUE 'EXTERNAL_AUDITOR';

-- 2. Phiếu quà tặng: số dư luôn trong [0, mệnh giá] (ứng dụng đã khoá FOR UPDATE; đây là lớp chặn cuối ở CSDL)
ALTER TABLE "gift_vouchers" ADD CONSTRAINT "gift_vouchers_balance_chk" CHECK ("face_value" > 0 AND "balance" >= 0 AND "balance" <= "face_value");

-- 3. Chuỗi băm nhật ký: mỗi dòng đã niêm phong có số thứ tự liên tục, băm của dòng trước và băm của chính nó.
--    entry_hash = SHA-256(prev_hash | chain_seq | nội dung dòng). Sửa / xoá một dòng, chèn hay bỏ dòng giữa chuỗi đều làm lệch băm.
ALTER TABLE "audit_logs" ADD COLUMN "chain_seq" BIGINT, ADD COLUMN "entry_hash" TEXT, ADD COLUMN "prev_hash" TEXT;
CREATE UNIQUE INDEX "audit_logs_chain_seq_key" ON "audit_logs"("chain_seq");
CREATE INDEX "audit_logs_unsealed_idx" ON "audit_logs"("id") WHERE "chain_seq" IS NULL;

CREATE FUNCTION audit_entry_hash(prev TEXT, seq BIGINT, r "audit_logs") RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT encode(sha256(convert_to(concat_ws(E'\x1f',
    prev, seq::text, r.id::text, to_char(r.at, 'YYYY-MM-DD"T"HH24:MI:SS.MS'),
    coalesce(r.actor, ''), r.actor_type, coalesce(r.property_id, ''), r.action, r.entity, coalesce(r.entity_id, ''),
    r.sensitive::text, coalesce(r.before::text, ''), coalesce(r.after::text, '')
  ), 'UTF8')), 'hex')
$$;

-- Niêm phong các dòng đã commit chưa có trong chuỗi (theo id). Một bộ niêm phong tại một thời điểm (khoá tư vấn).
CREATE FUNCTION audit_chain_seal(max_rows INT) RETURNS INT LANGUAGE plpgsql AS $$
DECLARE
  prev TEXT;
  seq BIGINT;
  h TEXT;
  r "audit_logs";
  n INT := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(7300339);
  SELECT entry_hash, chain_seq INTO prev, seq FROM "audit_logs" WHERE chain_seq IS NOT NULL ORDER BY chain_seq DESC LIMIT 1;
  prev := coalesce(prev, repeat('0', 64));
  seq := coalesce(seq, 0);
  FOR r IN SELECT * FROM "audit_logs" WHERE chain_seq IS NULL ORDER BY id LIMIT max_rows FOR UPDATE SKIP LOCKED LOOP
    seq := seq + 1;
    h := audit_entry_hash(prev, seq, r);
    UPDATE "audit_logs" SET chain_seq = seq, prev_hash = prev, entry_hash = h WHERE id = r.id;
    prev := h;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

-- Kiểm tra toàn chuỗi: trả số dòng đã xét và dòng hỏng đầu tiên (nếu có)
CREATE FUNCTION audit_chain_verify() RETURNS TABLE(checked BIGINT, head_seq BIGINT, head_hash TEXT, bad_seq BIGINT, reason TEXT) LANGUAGE plpgsql STABLE AS $$
DECLARE
  prev TEXT := repeat('0', 64);
  expect BIGINT := 0;
  r "audit_logs";
BEGIN
  checked := 0;
  FOR r IN SELECT * FROM "audit_logs" WHERE chain_seq IS NOT NULL ORDER BY chain_seq LOOP
    expect := expect + 1;
    IF r.chain_seq <> expect THEN bad_seq := r.chain_seq; reason := 'thiếu dòng ' || expect; RETURN NEXT; RETURN; END IF;
    IF r.prev_hash IS DISTINCT FROM prev THEN bad_seq := r.chain_seq; reason := 'băm dòng trước không khớp'; RETURN NEXT; RETURN; END IF;
    IF r.entry_hash IS DISTINCT FROM audit_entry_hash(prev, r.chain_seq, r) THEN bad_seq := r.chain_seq; reason := 'nội dung đã bị sửa'; RETURN NEXT; RETURN; END IF;
    prev := r.entry_hash;
    checked := checked + 1;
  END LOOP;
  head_seq := expect;
  head_hash := prev;
  RETURN NEXT;
END $$;

-- Nhật ký chỉ ghi thêm: không xoá; dòng chưa niêm phong chỉ được gán số chuỗi, dòng đã niêm phong không sửa được.
CREATE FUNCTION audit_log_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'AUDIT_IMMUTABLE: nhật ký hệ thống chỉ ghi thêm, không xoá được' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.chain_seq IS NOT NULL THEN
    RAISE EXCEPTION 'AUDIT_SEALED: dòng nhật ký đã niêm phong, không sửa được' USING ERRCODE = 'P0001';
  END IF;
  IF (NEW.id, NEW.at, NEW.actor, NEW.actor_type, NEW.property_id, NEW.action, NEW.entity, NEW.entity_id, NEW.sensitive, NEW.before::text, NEW.after::text)
     IS DISTINCT FROM (OLD.id, OLD.at, OLD.actor, OLD.actor_type, OLD.property_id, OLD.action, OLD.entity, OLD.entity_id, OLD.sensitive, OLD.before::text, OLD.after::text) THEN
    RAISE EXCEPTION 'AUDIT_IMMUTABLE: nội dung nhật ký không sửa được' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER audit_logs_guard BEFORE UPDATE OR DELETE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION audit_log_guard();

-- 4. Thông báo "Có gì mới" sau mỗi lần cập nhật: ghi chú đã xem gần nhất của từng tài khoản
ALTER TABLE "users" ADD COLUMN "last_seen_release" TEXT;
