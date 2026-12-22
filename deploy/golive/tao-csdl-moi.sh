#!/bin/sh
# Dựng CSDL go-live SẠCH từ CSDL đang chạy: chỉ chép CẤU HÌNH (bang-cau-hinh.txt) và nội dung website, không chép giao dịch.
# Chạy trong container postgres:16 của bộ cài (có psql, pg_dump), KHÔNG đụng CSDL đang chạy ngoài việc đọc:
#   docker compose run --rm -v "${PWD}/golive:/golive" --entrypoint sh backup /golive/tao-csdl-moi.sh <lệnh>
# Lệnh (theo thứ tự, xem deploy/golive/README.md):
#   tao                  tạo CSDL trống lcpms_golive (đã có thì dừng; thêm --ghi-de để xoá và tạo lại)
#   (migration chạy bằng image API, xem README)
#   chep-cau-hinh NGAY   chép cấu hình + website từ lcpms sang lcpms_golive, đặt ngày kinh doanh mọi cơ sở = NGAY (YYYY-MM-DD)
#   kiem-tra             đếm dòng, kiểm tra khoá ngoại, sổ cái trống
#   xuat                 xuất lcpms_golive ra /backups/lcpms-golive-<giờ>.dump (+ .sha256) để chuyển lên máy chủ
set -eu
SRC="${PGDATABASE:-lcpms}"
DST="${GOLIVE_DB:-lcpms_golive}"
LIST="$(dirname "$0")/bang-cau-hinh.txt"
cmd="${1:-}"

tables() { sed -e 's/#.*//' -e 's/[[:space:]]//g' "$LIST" | grep -v '^$'; }
q() { PGOPTIONS="-c client_min_messages=warning" psql -v ON_ERROR_STOP=1 -At -d "$1" -c "$2"; }

case "$cmd" in
tao)
  if [ "$(q postgres "select count(*) from pg_database where datname='$DST'")" = "1" ]; then
    [ "${2:-}" = "--ghi-de" ] || { echo "CSDL $DST đã có. Thêm --ghi-de để xoá và dựng lại."; exit 1; }
    q postgres "select pg_terminate_backend(pid) from pg_stat_activity where datname='$DST'" >/dev/null
    q postgres "drop database \"$DST\""
  fi
  q postgres "create database \"$DST\""
  echo "Đã tạo CSDL trống $DST. Bước tiếp: chạy migration (README mục 2)."
  ;;

chep-cau-hinh)
  day="${2:?Cần ngày go-live dạng YYYY-MM-DD}"
  echo "$day" | grep -Eq '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' || { echo "Ngày sai dạng: $day"; exit 1; }
  [ "$(q "$DST" "select count(*) from _prisma_migrations where finished_at is not null")" -gt 0 ] || { echo "$DST chưa chạy migration"; exit 1; }
  [ "$(q "$DST" "select count(*) from reservations")" = "0" ] || { echo "$DST đã có đặt phòng: chỉ chép cấu hình vào CSDL mới dựng"; exit 1; }
  # bảng trong danh sách mà CSDL không có (tên sai) thì dừng
  for t in $(tables); do
    [ "$(q "$SRC" "select to_regclass('public.$t') is not null")" = "t" ] || { echo "Không có bảng $t"; exit 1; }
  done
  tmp=/tmp/golive-config.dump
  args=""; for t in $(tables); do args="$args -t public.$t"; done
  # shellcheck disable=SC2086
  pg_dump -d "$SRC" -Fc --data-only $args -f "$tmp" 2>/tmp/golive-dump.err || { cat /tmp/golive-dump.err >&2; exit 1; }
  # cảnh báo khoá ngoại vòng của ledger_accounts là bình thường: nạp bằng --disable-triggers
  grep -v -e circular -e ledger_accounts -e disable-triggers -e 'full dump' /tmp/golive-dump.err >&2 || true
  # migration có chèn sẵn vài dòng mặc định vào các bảng này: xoá trước rồi nạp bản đang chạy
  list="$(tables | sed 's/^/public./' | paste -sd, -)"
  q "$DST" "truncate $list cascade" >/dev/null
  pg_restore -d "$DST" --data-only --disable-triggers --single-transaction "$tmp"
  rm -f "$tmp"
  # chuỗi số tự tăng theo giá trị lớn nhất đã nạp
  psql -v ON_ERROR_STOP=1 -q -d "$DST" <<'SQL'
DO $$
DECLARE r record; m bigint;
BEGIN
  FOR r IN SELECT s.relname seq, t.relname tbl, a.attname col FROM pg_class s
           JOIN pg_depend d ON d.objid = s.oid AND d.deptype IN ('a','i')
           JOIN pg_class t ON t.oid = d.refobjid JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
           JOIN pg_namespace n ON n.oid = s.relnamespace
           WHERE s.relkind = 'S' AND n.nspname = 'public' LOOP
    EXECUTE format('SELECT max(%I) FROM public.%I', r.col, r.tbl) INTO m;
    IF m IS NOT NULL THEN PERFORM setval(format('public.%I', r.seq), m); END IF;
  END LOOP;
END $$;
SQL
  # website (schema site, chủ lcsite): chép nguyên schema; site-db-init đặt lại chủ sở hữu khi chạy trên máy chủ
  if [ "$(q "$SRC" "select count(*) from pg_namespace where nspname='site'")" = "1" ]; then
    pg_dump -d "$SRC" -Fc -n site --no-owner -f /tmp/golive-site.dump
    q "$DST" "drop schema if exists site cascade" >/dev/null
    pg_restore -d "$DST" --no-owner --single-transaction /tmp/golive-site.dump
    rm -f /tmp/golive-site.dump
  fi
  # tài khoản thử (demo.*, gon.*, audit.*, test.*) không sang bản chạy thật; còn bị tham chiếu thì để lại ở trạng thái khoá
  PGOPTIONS='-c client_min_messages=notice' psql -v ON_ERROR_STOP=1 -q -d "$DST" <<'SQL'
DO $$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN SELECT id FROM users WHERE username ~ '^(demo|gon|audit|test)\.' LOOP
    BEGIN
      DELETE FROM user_positions WHERE user_id = r.id;
      DELETE FROM user_roles WHERE user_id = r.id;
      DELETE FROM users WHERE id = r.id;
      n := n + 1;
    EXCEPTION WHEN foreign_key_violation THEN
      UPDATE users SET is_active = false, locked_at = coalesce(locked_at, now()), lock_reason = coalesce(lock_reason, 'Tài khoản thử, khoá khi go-live') WHERE id = r.id;
    END;
  END LOOP;
  RAISE NOTICE 'Đã bỏ % tài khoản thử', n;
END $$;
SQL
  # ngày kinh doanh bắt đầu = ngày go-live
  q "$DST" "update properties set business_date = date '$day'" >/dev/null
  echo "Đã chép $(tables | wc -l | tr -d ' ') bảng cấu hình sang $DST, ngày kinh doanh $day. Bước tiếp: kiem-tra."
  ;;

kiem-tra)
  echo "== Bảng cấu hình (dòng: nguồn / go-live)"
  bad=0
  for t in $(tables); do
    a="$(q "$SRC" "select count(*) from public.$t")"; b="$(q "$DST" "select count(*) from public.$t")"
    [ "$a" = "0" ] && [ "$b" = "0" ] && continue
    flag=""
    if [ "$a" != "$b" ]; then
      case "$t" in users|user_roles|user_positions) flag="  (đã bỏ tài khoản thử)" ;; *) flag="  <-- LỆCH"; bad=1 ;; esac
    fi
    echo "$t: $a / $b$flag"
  done
  echo "== Khoá ngoại hỏng (phải trống)"
  # mọi ràng buộc khoá ngoại: đếm dòng con trỏ tới dòng cha không có
  fk="$(psql -v ON_ERROR_STOP=1 -At -d "$DST" <<'SQL'
SELECT format('SELECT %L, count(*) FROM %s c WHERE (%s) IS NOT NULL AND NOT EXISTS (SELECT 1 FROM %s p WHERE (%s) = (%s)) HAVING count(*) > 0;',
  con.conname, con.conrelid::regclass,
  (SELECT string_agg(format('c.%I', a.attname), ',') FROM unnest(con.conkey) k JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k),
  con.confrelid::regclass,
  (SELECT string_agg(format('p.%I', a.attname), ',') FROM unnest(con.confkey) k JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k),
  (SELECT string_agg(format('c.%I', a.attname), ',') FROM unnest(con.conkey) k JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k))
FROM pg_constraint con JOIN pg_namespace n ON n.oid = con.connamespace WHERE con.contype = 'f' AND n.nspname = 'public';
SQL
)"
  broken="$(printf '%s\n' "$fk" | psql -At -d "$DST" 2>&1 || true)"
  if [ -n "$broken" ]; then echo "$broken"; bad=1; else echo "(không có)"; fi
  echo "== Giao dịch (phải 0 trước khi nạp đặt phòng)"
  for t in reservations folios folio_lines payments gl_entries gl_lines night_audits audit_logs; do
    echo "$t: $(q "$DST" "select count(*) from $t")"
  done
  echo "== Ngày kinh doanh"; q "$DST" "select id || ' ' || business_date from properties order by id"
  echo "== Tài khoản đang mở"; q "$DST" "select count(*) from users where is_active and locked_at is null"
  [ "$bad" = "0" ] && echo "KIỂM TRA ĐẠT" || { echo "KIỂM TRA CÓ LỖI"; exit 2; }
  ;;

xuat)
  mkdir -p /backups
  f="/backups/lcpms-golive-$(date +%Y%m%d-%H%M).dump"
  pg_dump -d "$DST" -Fc -f "$f.part"
  pg_restore --list "$f.part" >/dev/null
  mv "$f.part" "$f"
  (cd /backups && sha256sum "$(basename "$f")" > "$(basename "$f").sha256")
  echo "Đã xuất $f ($(du -h "$f" | cut -f1)), sha256 $(cut -c1-16 "$f.sha256")"
  ;;

*)
  sed -n '2,12p' "$0"; exit 1 ;;
esac
