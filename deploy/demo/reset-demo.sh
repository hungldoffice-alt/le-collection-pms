#!/usr/bin/env bash
# Làm mới BẢN DEMO ĐÀO TẠO: xoá CSDL demo, tạo lại (migrate + dữ liệu nền), dựng dữ liệu mẫu qua API demo.
# Chỉ đụng các dịch vụ demo-* và ổ dữ liệu demopgdata; KHÔNG đụng postgres, api, web của bản thật.
# Chạy tay:   bash deploy/demo/reset-demo.sh
# Mỗi đêm:    crontab -e  →  0 3 * * * cd /opt/lcpms && bash deploy/demo/reset-demo.sh >> deploy/demo/reset.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."
DC="docker compose --profile demo"
PROJECT=$(docker compose config --format json 2>/dev/null | python3 -c 'import sys,json;print(json.load(sys.stdin)["name"])' 2>/dev/null || echo lcpms)
echo "[$(date '+%F %T')] Làm mới bản demo (dự án $PROJECT)"

$DC stop demo-web demo-api demo-migrate demo-redis demo-postgres >/dev/null
$DC rm -f demo-web demo-api demo-migrate demo-redis demo-postgres >/dev/null
docker volume rm "${PROJECT}_demopgdata" >/dev/null 2>&1 || true

# migrate + dữ liệu nền chạy trong demo-migrate (API demo chờ nó xong)
$DC up -d demo-web
for i in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$($DC ps -q demo-api)" 2>/dev/null)" = healthy ] && break
  sleep 5
done
$DC run --rm --no-deps demo-migrate node_modules/.bin/tsx prisma/demo-seed.ts
echo "[$(date '+%F %T')] Xong"
