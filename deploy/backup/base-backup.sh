#!/bin/sh
# Phase 60: bản sao lưu gốc (base backup) cho khôi phục theo thời điểm (PITR). Chạy TRONG container postgres (kết nối socket nội bộ):
#   docker compose exec -T postgres sh /scripts/base-backup.sh
# Ghi /wal-archive/base/<YYYYMMDD-HHMM>/ (base.tar.gz + pg_wal.tar.gz + .sha256), giữ PITR_KEEP_BASE bản gần nhất (mặc định 4)
# và xoá WAL cũ hơn bản gốc cũ nhất còn giữ. Không đụng dữ liệu đang chạy.
set -eu
root="${WAL_ARCHIVE_PATH:-/wal-archive}"
keep="${PITR_KEEP_BASE:-4}"
[ "$(psql -U "${POSTGRES_USER:-lcpms}" -d postgres -tAc 'SHOW archive_mode')" = "on" ] || { echo "archive_mode đang tắt: đặt PG_ARCHIVE_MODE=on trong deploy/.env rồi docker compose up -d"; exit 1; }
ts="$(date +%Y%m%d-%H%M)"
dst="$root/base/$ts"
mkdir -p "$root/base"
rm -rf "$dst.part"
pg_basebackup -U "${POSTGRES_USER:-lcpms}" -D "$dst.part" -Ft -z -X fetch -c fast -l "lcpms $ts"
(cd "$dst.part" && sha256sum ./*.tar.gz > SHA256SUMS)
mv "$dst.part" "$dst"
echo "$(date '+%F %T') base backup $dst ($(du -sh "$dst" | cut -f1))"
# giữ $keep bản; WAL trước bản cũ nhất còn giữ không còn cần
ls -1d "$root"/base/2* 2>/dev/null | sort | head -n "-$keep" | while read -r old; do rm -rf "$old"; echo "xoá base cũ $old"; done
seg="$(ls -1 "$root/wal" 2>/dev/null | grep -E '^[0-9A-F]{24}\.[0-9A-F]{8}\.backup$' | sort | tail -n "$keep" | head -n1 | cut -c1-24 || true)"
if [ -n "$seg" ] && command -v pg_archivecleanup >/dev/null; then
  pg_archivecleanup "$root/wal" "$seg" && echo "dọn WAL trước $seg"
fi
