#!/bin/sh
# Phase 60: archive_command của PostgreSQL: chép một đoạn WAL vào /wal-archive (thư mục trên máy, nên nằm trong OneDrive / NAS).
# PostgreSQL gọi: archive_command = '/scripts/wal-archive.sh %p %f'. Trả mã khác 0 thì PostgreSQL giữ WAL và thử lại.
# Không ghi đè: file đã có mà khác nội dung là lỗi (hai cụm CSDL dùng chung thư mục).
set -eu
src="$1"
name="$2"
dir="${WAL_ARCHIVE_PATH:-/wal-archive}/wal"
mkdir -p "$dir"
if [ -f "$dir/$name" ]; then
  cmp -s "$src" "$dir/$name" && exit 0
  echo "wal-archive: $name đã có với nội dung khác" >&2
  exit 1
fi
cp "$src" "$dir/$name.part"
sync "$dir/$name.part" 2>/dev/null || true
mv "$dir/$name.part" "$dir/$name"
