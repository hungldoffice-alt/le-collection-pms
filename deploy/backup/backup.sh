#!/bin/sh
# Sao lưu CSDL bằng pg_dump (định dạng custom, nén). Chạy nền trong container "backup".
#   docker compose exec backup sh /scripts/backup.sh now   # sao lưu ngay
# Mỗi bản có file .sha256 đi kèm và được kiểm tra đọc được (pg_restore --list) trước khi coi là xong.
set -eu
HOUR="${BACKUP_HOUR:-2}"
KEEP="${BACKUP_KEEP_DAYS:-30}"
mkdir -p /backups

run() {
  f="/backups/lcpms-$(date +%Y%m%d-%H%M).dump"
  pg_dump -Fc -f "$f.part"
  # bản hỏng (đĩa đầy, mất kết nối giữa chừng) thì không được thay bản cũ
  if ! pg_restore --list "$f.part" >/dev/null 2>&1; then
    rm -f "$f.part"
    echo "$(date '+%F %T') LỖI: bản sao lưu không đọc được, đã bỏ" >&2
    return 1
  fi
  mv "$f.part" "$f"
  (cd /backups && sha256sum "$(basename "$f")" > "$(basename "$f").sha256")
  find /backups -maxdepth 1 -name 'lcpms-*.dump' -mtime +"$KEEP" -delete
  find /backups -maxdepth 1 -name 'lcpms-*.dump.sha256' -mtime +"$KEEP" -delete
  echo "$(date '+%F %T') đã sao lưu $f ($(du -h "$f" | cut -f1)), sha256 $(cut -c1-12 "$f.sha256")…"
}

if [ "${1:-}" = "now" ]; then run; exit $?; fi

last=""
while true; do
  today="$(date +%F)"
  if [ "$(date +%H | sed 's/^0//')" -ge "$HOUR" ] && [ "$last" != "$today" ]; then
    if run; then last="$today"; else echo "$(date '+%F %T') sao lưu lỗi, thử lại sau 5 phút"; fi
  fi
  sleep 300
done
