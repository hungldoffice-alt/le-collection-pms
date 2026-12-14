#!/bin/sh
# Tạo tài khoản CSDL riêng cho website (lcsite) và schema "site" trong CSDL lcpms.
# lcsite chỉ có quyền trên schema "site", không đọc được bảng PMS (khách, folio, kế toán).
# Chạy lại được: đã có thì chỉ đặt lại mật khẩu theo SITE_DB_PASSWORD.
set -eu
: "${SITE_DB_PASSWORD:?Đặt SITE_DB_PASSWORD trong deploy/.env}"
until pg_isready -q; do sleep 1; done
psql -v ON_ERROR_STOP=1 -v pw="$SITE_DB_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE lcsite LOGIN PASSWORD %L', :'pw') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lcsite') \gexec
SELECT format('ALTER ROLE lcsite LOGIN PASSWORD %L', :'pw') \gexec
CREATE SCHEMA IF NOT EXISTS site AUTHORIZATION lcsite;
ALTER SCHEMA site OWNER TO lcsite;
REVOKE ALL ON SCHEMA public FROM lcsite;
ALTER ROLE lcsite SET search_path = site;
-- Sau khi khôi phục bản sao lưu (pg_restore --no-owner) bảng website thuộc lcpms: trả lại cho lcsite (chuỗi số tự tăng đi theo bảng)
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.relname, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'site' AND c.relkind IN ('r', 'v', 'm', 'p') AND pg_get_userbyid(c.relowner) <> 'lcsite' LOOP
    EXECUTE format('ALTER %s site.%I OWNER TO lcsite', CASE r.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' ELSE 'TABLE' END, r.relname);
  END LOOP;
  FOR r IN SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
           WHERE n.nspname = 'site' AND t.typtype = 'e' AND pg_get_userbyid(t.typowner) <> 'lcsite' LOOP
    EXECUTE format('ALTER TYPE site.%I OWNER TO lcsite', r.typname);
  END LOOP;
END $$;
SQL
echo "lcsite + schema site: sẵn sàng"
