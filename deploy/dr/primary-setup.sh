#!/bin/sh
# Phase 108: chuẩn bị máy CHÍNH cho bản sao ở vùng dự phòng. Chạy TRONG container postgres của máy chính:
#   docker compose cp dr/primary-setup.sh postgres:/tmp/primary-setup.sh
#   docker compose exec -T -e REPL_PASSWORD=... postgres sh /tmp/primary-setup.sh
# Việc làm: tạo vai trò sao chép (REPLICATION, không đọc / ghi bảng nghiệp vụ), tạo replication slot "dr_standby" để máy chính
# giữ WAL cho tới khi bản sao nhận đủ (bản sao mất mạng vẫn bắt kịp được). Chỉ IN RA dòng pg_hba cần thêm: script KHÔNG tự sửa
# pg_hba.conf hay tường lửa; quản trị tự thêm sau khi đã có kênh mã hoá (WireGuard / VPN) giữa hai vùng.
set -eu
: "${REPL_PASSWORD:?Đặt REPL_PASSWORD (chỉ dùng cho kết nối sao chép, khác POSTGRES_PASSWORD)}"
U="${POSTGRES_USER:-lcpms}"
SLOT="${DR_SLOT_NAME:-dr_standby}"
STANDBY_CIDR="${DR_STANDBY_CIDR:-10.99.0.2/32}"
psql -v ON_ERROR_STOP=1 -U "$U" -d postgres -v pw="$REPL_PASSWORD" -v slot="$SLOT" <<'SQL'
SELECT format('CREATE ROLE lcpms_repl WITH REPLICATION LOGIN PASSWORD %L', :'pw') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lcpms_repl') \gexec
SELECT format('ALTER ROLE lcpms_repl WITH REPLICATION LOGIN PASSWORD %L', :'pw') \gexec
SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_replication_slots WHERE slot_name = :'slot') THEN 'slot đã có'
            ELSE (SELECT 'đã tạo slot ' || slot_name FROM pg_create_physical_replication_slot(:'slot')) END AS slot;
SQL
for k in wal_level max_wal_senders max_replication_slots wal_keep_size archive_mode; do
  printf '%-22s %s\n' "$k" "$(psql -U "$U" -d postgres -tAc "SHOW $k")"
done
cat <<TXT

Việc quản trị tự làm (script không đụng tới):
  1. Kênh mã hoá giữa hai vùng (WireGuard). Bản sao nối tới máy chính qua địa chỉ trong kênh, không mở cổng 5432 ra Internet.
  2. Thêm vào pg_hba.conf của máy chính rồi chạy SELECT pg_reload_conf():
       hostssl replication lcpms_repl ${STANDBY_CIDR} scram-sha-256
  3. Theo dõi slot: slot không hoạt động lâu sẽ giữ WAL và làm đầy đĩa máy chính (xem /api/health/replication, mục slots.retained_mb).
     Bỏ hẳn vùng dự phòng thì gỡ slot: SELECT pg_drop_replication_slot('${SLOT}');
TXT
