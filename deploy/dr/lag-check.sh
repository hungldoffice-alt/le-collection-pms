#!/bin/sh
# Phase 108: đo độ trễ bản sao so với RPO (mặc định 5 phút). Chạy được trên cả hai máy, trong container postgres.
# Mã thoát: 0 = trong RPO, 1 = trên một nửa RPO (cảnh báo), 2 = vượt RPO hoặc không có bản sao nào đang nối.
set -eu
U="${POSTGRES_USER:-lcpms}"
RPO=$(( ${DR_RPO_MINUTES:-5} * 60 ))
if [ "$(psql -U "$U" -d postgres -tAc 'SELECT pg_is_in_recovery()')" = "t" ]; then
  role=standby
  lag="$(psql -U "$U" -d postgres -tAc "SELECT COALESCE(EXTRACT(EPOCH FROM now() - pg_last_xact_replay_timestamp())::int, -1)")"
else
  role=primary
  n="$(psql -U "$U" -d postgres -tAc 'SELECT count(*) FROM pg_stat_replication')"
  lag="$(psql -U "$U" -d postgres -tAc "SELECT COALESCE(max(EXTRACT(EPOCH FROM replay_lag))::int, -1) FROM pg_stat_replication")"
  # Máy chính không có ghi mới thì replay_lag trống: coi như 0 khi vẫn có bản sao đang nối
  if [ "$lag" = "-1" ] && [ "$n" -gt 0 ]; then lag=0; fi
fi
if [ "$lag" = "-1" ]; then
  echo "$role: không có bản sao đang nối / chưa nhận giao dịch nào"
  exit 2
fi
echo "$role: trễ ${lag}s (RPO ${RPO}s)"
if [ "$lag" -gt "$RPO" ]; then exit 2; fi
if [ "$lag" -gt $(( RPO / 2 )) ]; then exit 1; fi
exit 0
