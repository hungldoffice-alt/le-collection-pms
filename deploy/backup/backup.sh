#!/bin/sh
# Sao lưu CSDL bằng pg_dump (định dạng custom, nén). Chạy nền trong container "backup".
#   docker compose exec backup sh /scripts/backup.sh now   # sao lưu ngay
set -eu
HOUR="${BACKUP_HOUR:-2}"
KEEP="${BACKUP_KEEP_DAYS:-14}"
mkdir -p /backups

run() {
  f="/backups/lcpms-$(date +%Y%m%d-%H%M).dump"
  pg_dump -Fc -f "$f.part"
  mv "$f.part" "$f"
  find /backups -maxdepth 1 -name 'lcpms-*.dump' -mtime +"$KEEP" -delete
  echo "$(date '+%F %T') đã sao lưu $f ($(du -h "$f" | cut -f1))"
}

if [ "${1:-}" = "now" ]; then run; exit 0; fi

last=""
while true; do
  today="$(date +%F)"
  if [ "$(date +%H | sed 's/^0//')" -ge "$HOUR" ] && [ "$last" != "$today" ]; then
    if run; then last="$today"; else echo "$(date '+%F %T') sao lưu lỗi, thử lại sau 5 phút"; fi
  fi
  sleep 300
done
