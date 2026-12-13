#!/bin/sh
# Bản sao thứ ba của 3-2-1: chép bản sao lưu hằng ngày, kho ảnh và WAL (PITR) ra ngoài máy, ĐÃ MÃ HOÁ, bằng rclone.
# Chạy trong container "offsite" (docker compose --profile offsite up -d), xem docs/BACKUP_3-2-1.md.
#   docker compose run --rm offsite now    # chép ngay một lần
# OFFSITE_REMOTE phải là remote kiểu "crypt" của rclone (mã hoá tên và nội dung tệp bằng mật khẩu riêng, bọc ngoài S3 / OneDrive /
# Google Drive / ổ ngoài). Remote không mã hoá thì từ chối chép. Chỉ thêm và xoá bản cũ hơn OFFSITE_KEEP_DAYS, không đồng bộ xoá.
set -u
REMOTE="${OFFSITE_REMOTE:-}"
EVERY="${OFFSITE_INTERVAL_MIN:-60}"
KEEP="${OFFSITE_KEEP_DAYS:-90}"
mkdir -p /status

status() {
  d="$(printf '%s' "$3" | tr -d '"\\' | tr '\n' ' ' | cut -c1-300)"
  printf '{"job":"%s","ok":%s,"level":"%s","at":"%s","detail":"%s"}\n' "$1" "$2" "${4:-error}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$d" > "/status/$1.json.part" \
    && mv "/status/$1.json.part" "/status/$1.json"
}

once() {
  if [ -z "$REMOTE" ]; then
    status offsite false "Chưa đặt OFFSITE_REMOTE"
    return 1
  fi
  name="${REMOTE%%:*}"
  if ! rclone config show "$name" 2>/dev/null | grep -Eq '^type *= *crypt'; then
    echo "$(date '+%F %T') LỖI: remote $name không phải kiểu crypt (chưa mã hoá), không chép" >&2
    status offsite false "Remote $name không phải kiểu crypt: bản sao ngoài máy phải được mã hoá"
    return 1
  fi
  base="${REMOTE%/}"
  case "$base" in *:) ;; *) base="$base/" ;; esac
  err=""
  rclone copy /backups "${base}dumps" --filter '- *.part' --filter '+ lcpms-*' --filter '- *' -q || err="${err}bản sao lưu; "
  if [ -d /wal-archive/wal ] || [ -d /wal-archive/base ]; then
    rclone copy /wal-archive "${base}wal-archive" --filter '- *.part' --filter '- *.part/**' -q || err="${err}WAL; "
  fi
  rclone delete "${base}dumps" --min-age "${KEEP}d" -q || err="${err}dọn bản cũ; "
  if [ -n "$err" ]; then
    echo "$(date '+%F %T') LỖI chép ra ngoài máy: $err" >&2
    status offsite false "Lỗi khi chép: $err"
    return 1
  fi
  n="$(rclone lsf "${base}dumps" --include 'lcpms-*.dump' 2>/dev/null | wc -l | tr -d ' ')"
  last="$(rclone lsf "${base}dumps" --include 'lcpms-*.dump' 2>/dev/null | sort | tail -n1)"
  echo "$(date '+%F %T') đã chép ra ngoài máy: $n bản, mới nhất $last"
  status offsite true "$n bản ngoài máy, mới nhất $last"
}

if [ "${1:-}" = "now" ]; then once; exit $?; fi
while true; do
  once || true
  sleep $((EVERY * 60))
done
