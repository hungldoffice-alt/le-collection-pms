#!/bin/sh
# Phase 108: THĂNG CẤP bản sao ở vùng dự phòng thành máy chính. Chạy TRÊN MÁY DỰ PHÒNG, trong thư mục deploy/:
#   sh dr/promote.sh            (hỏi xác nhận)
#   sh dr/promote.sh --yes      (khi giám đốc đã quyết định, ghi vào sổ sự cố)
# Không đảo ngược được: sau khi thăng cấp, máy chính cũ phải dựng lại làm bản sao (docs/DR_MULTI_REGION.md mục 6) trước khi dùng lại.
set -eu
cd "$(dirname "$0")/.."
C="docker compose -f docker-compose.yml -f dr/docker-compose.dr.yml"
if [ "$($C exec -T postgres psql -U lcpms -d postgres -tAc 'SELECT pg_is_in_recovery()')" != "t" ]; then
  echo "Máy này không phải bản sao (đã là máy chính?). Dừng."
  exit 1
fi
$C exec -T postgres sh /dr/lag-check.sh || echo "CẢNH BÁO: độ trễ vượt ngưỡng; thao tác sau giao dịch cuối phải nhập lại (runbook mục 5)."
last="$($C exec -T postgres psql -U lcpms -d postgres -tAc 'SELECT pg_last_xact_replay_timestamp()')"
echo "Giao dịch cuối đã có ở máy dự phòng: $last"
if [ "${1:-}" != "--yes" ]; then
  printf 'Gõ THANG CAP để thăng cấp máy này thành máy chính: '
  read -r ans
  if [ "$ans" != "THANG CAP" ]; then echo "Huỷ."; exit 1; fi
fi
t0=$(date +%s)
$C exec -T postgres psql -U lcpms -d postgres -tAc 'SELECT pg_promote(wait => true, wait_seconds => 60)'
# Bật ứng dụng ở vùng dự phòng (ảnh đã kéo sẵn; .env giống máy chính: JWT_SECRET, REDIS_PASSWORD, khoá webhook)
$C --profile app up -d
i=0
while [ $i -lt 60 ]; do
  if curl -fsS "http://127.0.0.1:${API_PORT:-4000}/api/health" >/dev/null 2>&1; then break; fi
  i=$((i + 1))
  sleep 2
done
echo "Đã thăng cấp sau $(( $(date +%s) - t0 ))s. Tiếp theo (docs/DR_MULTI_REGION.md mục 4): DNS, webhook ngân hàng, báo lễ tân."
