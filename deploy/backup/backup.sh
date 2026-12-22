#!/bin/sh
# Sao lưu CSDL bằng pg_dump (định dạng custom, nén). Chạy nền trong container "backup".
#   docker compose exec backup sh /scripts/backup.sh now   # sao lưu ngay
# Mỗi bản có file .sha256 đi kèm và được kiểm tra đọc được (pg_restore --list) trước khi coi là xong.
set -eu
HOUR="${BACKUP_HOUR:-2}"
KEEP="${BACKUP_KEEP_DAYS:-30}"
mkdir -p /backups /backups/.status

# Ghi trạng thái để API hiện trên trang Sức khoẻ kết nối và báo quản trị khi lỗi / quá hạn (docs/BACKUP_3-2-1.md).
# status <việc> <ok: true|false> <ghi chú> [warn = chỉ nhắc, không báo động]
status() {
  d="$(printf '%s' "$3" | tr -d '"\\' | tr '\n' ' ' | cut -c1-300)"
  printf '{"job":"%s","ok":%s,"level":"%s","at":"%s","detail":"%s"}\n' "$1" "$2" "${4:-error}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$d" > "/backups/.status/$1.json.part" \
    && mv "/backups/.status/$1.json.part" "/backups/.status/$1.json"
}

run() {
  f="/backups/lcpms-$(date +%Y%m%d-%H%M).dump"
  if ! pg_dump -Fc -f "$f.part"; then
    rm -f "$f.part"
    status backup false "pg_dump lỗi (CSDL không kết nối được hoặc ổ đầy)"
    return 1
  fi
  # bản hỏng (đĩa đầy, mất kết nối giữa chừng) thì không được thay bản cũ
  if ! pg_restore --list "$f.part" >/dev/null 2>&1; then
    rm -f "$f.part"
    echo "$(date '+%F %T') LỖI: bản sao lưu không đọc được, đã bỏ" >&2
    status backup false "Bản sao lưu không đọc được (pg_restore --list), đã bỏ"
    return 1
  fi
  mv "$f.part" "$f"
  (cd /backups && sha256sum "$(basename "$f")" > "$(basename "$f").sha256")
  find /backups -maxdepth 1 -name 'lcpms-*.dump' -mtime +"$KEEP" -delete
  find /backups -maxdepth 1 -name 'lcpms-*.dump.sha256' -mtime +"$KEEP" -delete
  echo "$(date '+%F %T') đã sao lưu $f ($(du -h "$f" | cut -f1)), sha256 $(cut -c1-12 "$f.sha256")…"
  status backup true "$(basename "$f") $(du -h "$f" | cut -f1)"
  media
}

# Phase 82: kho ảnh nằm ngoài CSDL: nén kèm bản sao lưu (bỏ tệp tạm .tmp); lỗi kho ảnh không làm hỏng bản CSDL.
# 21/12/2026: thêm ảnh tải lên trong CMS website (/site-media), trước đây không được sao lưu.
media() {
  archive /media lcpms-media "kho ảnh"
  archive /site-media lcpms-site-media "ảnh website"
}

# archive <thư mục> <tiền tố tệp> <tên hiển thị>
archive() {
  [ -d "$1" ] || return 0
  [ -n "$(find "$1" -mindepth 1 -maxdepth 1 ! -name .tmp 2>/dev/null | head -n1)" ] || return 0
  m="/backups/$2-$(date +%Y%m%d-%H%M).tar.gz"
  if tar -czf "$m.part" -C "$1" --exclude=./.tmp . 2>/dev/null; then
    mv "$m.part" "$m"
    (cd /backups && sha256sum "$(basename "$m")" > "$(basename "$m").sha256")
    find /backups -maxdepth 1 -name "$2-*.tar.gz*" -mtime +"$KEEP" -delete
    echo "$(date '+%F %T') đã sao lưu $3 $m ($(du -h "$m" | cut -f1))"
  else
    rm -f "$m.part"
    echo "$(date '+%F %T') LỖI: không nén được $3" >&2
  fi
}

if [ "${1:-}" = "now" ]; then run; exit $?; fi

# Phase 60: PITR bật mà bản gốc (base backup) cũ hơn 8 ngày hoặc WAL không mới hơn 15 phút thì báo
pitr_check() {
  if [ "${PG_ARCHIVE_MODE:-off}" != "on" ]; then
    status pitr false "PITR đang tắt (PG_ARCHIVE_MODE=off): chỉ khôi phục được về bản sao lưu hằng ngày" warn
    return 0
  fi
  [ -d /wal-archive ] || { status pitr false "Không thấy thư mục WAL"; return 0; }
  msg=""
  if [ -z "$(find /wal-archive/base -mindepth 1 -maxdepth 1 -type d -name '2*' -mtime -8 2>/dev/null | head -n1)" ]; then
    echo "$(date '+%F %T') CẢNH BÁO PITR: chưa có base backup trong 8 ngày (docker compose exec -T postgres sh /scripts/base-backup.sh)" >&2
    msg="Chưa có bản gốc (base backup) trong 8 ngày. "
  fi
  if [ -z "$(find /wal-archive/wal -maxdepth 1 -type f -mmin -15 2>/dev/null | head -n1)" ]; then
    echo "$(date '+%F %T') CẢNH BÁO PITR: không có WAL mới trong 15 phút (kiểm tra archive_command, dung lượng ổ)" >&2
    msg="${msg}Không có WAL mới trong 15 phút."
  fi
  if [ -n "$msg" ]; then status pitr false "$msg"; else status pitr true "Bản gốc trong 8 ngày, WAL mới trong 15 phút"; fi
}

last=""
lastcheck=0
while true; do
  today="$(date +%F)"
  if [ "$(date +%H | sed 's/^0//')" -ge "$HOUR" ] && [ "$last" != "$today" ]; then
    if run; then last="$today"; else echo "$(date '+%F %T') sao lưu lỗi, thử lại sau 5 phút"; fi
  fi
  now="$(date +%s)"
  if [ $((now - lastcheck)) -ge 900 ]; then pitr_check; lastcheck="$now"; fi
  sleep 300
done
