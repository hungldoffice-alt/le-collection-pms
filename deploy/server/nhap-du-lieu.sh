#!/usr/bin/env bash
# Nạp CSDL go-live (và ảnh) vào máy chủ MỚI, lần đầu. Xem deploy/server/README.md bước 6.
#   bash deploy/server/nhap-du-lieu.sh /srv/lcpms-data/import/lcpms-golive-20261225-0100.dump [kho-anh.tar.gz] [anh-website.tar.gz]
# Kiểm tra SHA-256 (tệp .sha256 cạnh tệp dump), dựng ứng dụng, khởi động CSDL, nạp dữ liệu, chạy migration còn thiếu, bật toàn bộ.
# Chỉ dùng cho máy chủ mới: CSDL đã có đặt phòng thì dừng (khôi phục bản sao lưu trên máy đang chạy: deploy/README.md mục 5).
set -euo pipefail
cd "$(dirname "$0")/.."   # deploy/
dump="${1:?Cần đường dẫn tệp .dump}"
media="${2:-}"; sitemedia="${3:-}"
[ -f .env ] || { echo "Chưa có deploy/.env: chạy chuan-bi-env.sh trước"; exit 1; }
[ -f "$dump" ] || { echo "Không thấy $dump"; exit 1; }
. ./server/doc-env.sh .env
BACKUP_DIR="${BACKUP_DIR:-./backups}"

echo "== Kiểm tra tệp"
for f in "$dump" $media $sitemedia; do
  if [ -f "$f.sha256" ]; then (cd "$(dirname "$f")" && sha256sum -c "$(basename "$f").sha256"); else echo "CẢNH BÁO: không có $f.sha256, bỏ qua kiểm tra mã"; fi
done

echo "== Dựng ứng dụng (lần đầu 10-40 phút)"
# Phiên bản hiện trên PMS = commit đang chạy (không giữ giá trị cũ từ .env máy trước)
ver="$(git -C .. rev-parse --short HEAD 2>/dev/null || true)"
if [ -n "$ver" ]; then if grep -q "^APP_VERSION=" .env; then sed -i "s/^APP_VERSION=.*/APP_VERSION=$ver/" .env; else echo "APP_VERSION=$ver" >> .env; fi; export APP_VERSION="$ver"; fi
mkdir -p "${CONTINGENCY_DIR:-./contingency}" && chown 1000:1000 "${CONTINGENCY_DIR:-./contingency}" 2>/dev/null || true
docker compose build

echo "== Khởi động CSDL"
docker compose up -d postgres redis
until docker compose exec -T postgres pg_isready -U lcpms -d lcpms >/dev/null 2>&1; do sleep 2; done
n="$(docker compose exec -T postgres psql -U lcpms -d lcpms -Atc "select to_regclass('public.reservations') is not null and exists(select 1 from reservations)" || echo f)"
[ "$n" != "t" ] || { echo "CSDL đã có đặt phòng: dừng, không ghi đè."; exit 1; }

echo "== Nạp dữ liệu"
mkdir -p "$BACKUP_DIR"
cp "$dump" "$BACKUP_DIR/" ; [ -f "$dump.sha256" ] && cp "$dump.sha256" "$BACKUP_DIR/"
docker compose run --rm --no-deps --entrypoint sh backup /scripts/restore.sh "/backups/$(basename "$dump")"

for pair in "$media:${MEDIA_DIR:-./media}" "$sitemedia:${SITE_MEDIA_DIR:-./site-media}"; do
  src="${pair%%:*}"; dst="${pair#*:}"
  [ -n "$src" ] || continue
  mkdir -p "$dst" && tar -xzf "$src" -C "$dst" --no-same-owner && chown -R 1000:1000 "$dst" && echo "Đã giải nén $(basename "$src") vào $dst"
done

echo "== Migration còn thiếu + bật toàn bộ (PMS, website, sao lưu)"
docker compose up -d
sleep 20
docker compose ps
echo
echo "Bước tiếp: bash deploy/server/kiem-tra.sh"
