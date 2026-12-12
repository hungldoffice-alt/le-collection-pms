#!/bin/sh
# Khôi phục CSDL từ một bản sao lưu. GHI ĐÈ toàn bộ dữ liệu hiện tại.
#   docker compose stop api web
#   docker compose exec backup sh /scripts/restore.sh /backups/lcpms-20261208-0200.dump
#   docker compose start api web
set -eu
f="${1:?Cần đường dẫn file .dump trong /backups}"
[ -f "$f" ] || { echo "Không thấy $f"; exit 1; }
if [ -f "$f.sha256" ]; then
  (cd "$(dirname "$f")" && sha256sum -c "$(basename "$f").sha256") || { echo "SAI mã SHA-256, dừng khôi phục"; exit 2; }
fi
pg_restore --list "$f" >/dev/null || { echo "File không đọc được, dừng khôi phục"; exit 2; }
echo "Khôi phục $f vào CSDL $PGDATABASE (ghi đè dữ liệu hiện tại)..."
pg_restore --clean --if-exists --no-owner --single-transaction -d "$PGDATABASE" "$f"
echo "Xong."
