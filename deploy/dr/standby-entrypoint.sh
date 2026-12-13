#!/bin/sh
# Phase 108: khởi động postgres ở vùng DỰ PHÒNG dưới dạng bản sao chỉ đọc (hot standby) của máy chính.
# Lần đầu (thư mục dữ liệu trống): pg_basebackup -R từ máy chính qua slot DR_SLOT_NAME, tự ghi standby.signal + primary_conninfo.
# Các lần sau: khởi động bình thường và tiếp tục nhận WAL. Đã thăng cấp (promote) thì chạy như máy chính, không sao chép lại.
set -eu
PGDATA="${PGDATA:-/var/lib/postgresql/data}"
: "${DR_PRIMARY_HOST:?Đặt DR_PRIMARY_HOST (địa chỉ máy chính trong kênh WireGuard)}"
: "${REPL_PASSWORD:?Đặt REPL_PASSWORD}"
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  echo "$(date '+%F %T') dữ liệu trống: sao bản gốc từ $DR_PRIMARY_HOST"
  mkdir -p "$PGDATA"
  chown -R postgres:postgres "$PGDATA"
  chmod 700 "$PGDATA"
  export PGPASSWORD="$REPL_PASSWORD"
  gosu postgres pg_basebackup -h "$DR_PRIMARY_HOST" -p "${DR_PRIMARY_PORT:-5432}" -U lcpms_repl -D "$PGDATA" \
    -X stream -S "${DR_SLOT_NAME:-dr_standby}" -R -c fast --no-password \
    -d "sslmode=${DR_SSLMODE:-require} application_name=${DR_APP_NAME:-dr_standby}"
  unset PGPASSWORD
fi
exec docker-entrypoint.sh postgres -c hot_standby=on -c hot_standby_feedback=on -c max_standby_streaming_delay=30s
