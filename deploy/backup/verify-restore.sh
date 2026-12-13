#!/bin/sh
# Diễn tập khôi phục: nạp một bản sao lưu vào CSDL TẠM (lcpms_verify_*), đếm số dòng các bảng chính rồi xoá CSDL tạm.
# KHÔNG đụng CSDL đang chạy.
#   docker compose exec backup sh /scripts/verify-restore.sh                 # bản mới nhất
#   docker compose exec backup sh /scripts/verify-restore.sh /backups/lcpms-20261212-0200.dump
set -eu
f="${1:-$(ls -1t /backups/lcpms-*.dump 2>/dev/null | head -n1)}"
[ -n "$f" ] && [ -f "$f" ] || { echo "Không thấy bản sao lưu"; exit 1; }

if [ -f "$f.sha256" ]; then
  (cd "$(dirname "$f")" && sha256sum -c "$(basename "$f").sha256") || { echo "SAI mã SHA-256: file đã bị hỏng hoặc sửa"; exit 2; }
else
  echo "Cảnh báo: không có file .sha256 (bản tạo trước khi có kiểm tra mã)"
fi

db="lcpms_verify_$(date +%Y%m%d%H%M%S)"
cleanup() { dropdb --if-exists "$db" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM

echo "Nạp $f vào CSDL tạm $db..."
createdb "$db"
pg_restore --no-owner --exit-on-error -d "$db" "$f"

echo "Số dòng các bảng chính trong bản sao lưu:"
fail=0
for t in properties rooms users guests reservations folios folio_lines payments gl_entries audit_logs; do
  n="$(psql -d "$db" -tAc "SELECT count(*) FROM \"$t\"" 2>/dev/null || echo '?')"
  printf '  %-14s %s\n' "$t" "$n"
  [ "$n" = "?" ] && fail=1
done
n="$(psql -d "$db" -tAc "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL")"
echo "  migrations     $n"
[ "$fail" = 0 ] || { echo "LỖI: thiếu bảng trong bản sao lưu"; exit 3; }
# Phase 179: kiểm tra toàn vẹn (sổ cái cân, không trùng đêm phòng / giao dịch ngân hàng, đủ trigger bảo vệ)
if [ -f "$(dirname "$0")/integrity-checks.sql" ]; then
  echo "Kiểm tra toàn vẹn:"
  psql -d "$db" -tA -F ' ' -f "$(dirname "$0")/integrity-checks.sql" | while read -r name bad; do
    printf '  %-28s %s\n' "$name" "$bad"
    case "$name" in warn_*) ;; *) [ "$bad" = 0 ] || echo "FAIL $name" ;; esac
  done | tee /tmp/lc-integrity.txt
  if grep -q '^FAIL ' /tmp/lc-integrity.txt; then echo "LỖI: bản sao lưu không qua kiểm tra toàn vẹn"; exit 4; fi
fi
echo "Diễn tập khôi phục OK ($f)."
