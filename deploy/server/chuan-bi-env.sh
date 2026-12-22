#!/usr/bin/env bash
# Tạo / cập nhật deploy/.env cho máy chủ Internet (VPS). Xem deploy/server/README.md bước 4.
#   bash deploy/server/chuan-bi-env.sh --pms pms.lecollection.vn --site lecollection.vn --tu /srv/lcpms-data/import/env-hungld.env
# --tu <tệp .env cũ>  mang theo MỌI khoá và cấu hình của máy cũ. BẮT BUỘC khi chuyển dữ liệu cũ sang:
#                     GUEST_PII_ENC_KEY (giải mã số giấy tờ khách), TOTP_ENC_KEY hoặc JWT_SECRET (mã đăng nhập 2 lớp) phải giữ nguyên.
# Không có --tu: tạo mới, tự sinh khoá ngẫu nhiên cho các ô bắt buộc còn trống.
# Không in giá trị bí mật ra màn hình. Tệp .env cũ (nếu có) được giữ lại thành .env.bak-<giờ>.
set -euo pipefail
cd "$(dirname "$0")/.."   # thư mục deploy/
PMS=""; SITE=""; FROM=""; DATA=/srv/lcpms-data
while [ $# -gt 0 ]; do
  case "$1" in
    --pms) PMS="$2"; shift 2 ;;
    --site) SITE="$2"; shift 2 ;;
    --tu) FROM="$2"; shift 2 ;;
    --data) DATA="$2"; shift 2 ;;
    *) echo "Không hiểu tham số $1"; exit 1 ;;
  esac
done
[ -n "$PMS" ] && [ -n "$SITE" ] || { echo "Cần --pms <tên miền PMS> và --site <tên miền website>"; exit 1; }

if [ -n "$FROM" ]; then base="$FROM"; elif [ -f .env ]; then base=.env; else base=.env.example; fi
[ -f "$base" ] || { echo "Không thấy $base"; exit 1; }
tmp="$(mktemp)"
tr -d '\r' < "$base" > "$tmp"   # tệp từ Windows có \r cuối dòng
[ -f .env ] && cp -p .env ".env.bak-$(date +%Y%m%d-%H%M)"

get() { grep -E "^$1=" "$tmp" | tail -n1 | cut -d= -f2- || true; }
set_kv() {
  local k="$1" v="$2"
  # Giá trị có dấu cách (vd WEBSITE_ADDRESS "a, b") phải bọc ngoặc kép, kẻo `. .env` chạy phần sau như lệnh
  case "$v" in *[[:space:]]*) [[ "$v" == \"*\" ]] || v="\"$v\"";; esac
  if grep -qE "^$k=" "$tmp"; then
    awk -v k="$k" -v v="$v" 'BEGIN{FS=OFS="="} $1==k {print k"="v; next} {print}' "$tmp" > "$tmp.n" && mv "$tmp.n" "$tmp"
  else
    printf '%s=%s\n' "$k" "$v" >> "$tmp"
  fi
}
gen() { [ -n "$(get "$1")" ] || { set_kv "$1" "$2"; echo "  sinh mới $1"; }; }
hex() { openssl rand -hex "$1"; }

if [ -n "$FROM" ]; then
  for k in GUEST_PII_ENC_KEY JWT_SECRET POSTGRES_PASSWORD; do
    [ -n "$(get "$k")" ] || { echo "Tệp cũ thiếu $k: dừng (không tự sinh khoá mới khi chuyển dữ liệu cũ)"; rm -f "$tmp"; exit 1; }
  done
fi

echo "== Khoá bí mật (chỉ sinh những ô đang trống)"
gen POSTGRES_PASSWORD "$(hex 24)"
gen REDIS_PASSWORD "$(hex 24)"
gen JWT_SECRET "$(hex 32)"
gen GUEST_PII_ENC_KEY "$(openssl rand -base64 32)"
gen SITE_DB_PASSWORD "$(hex 24)"
gen SITE_PAYLOAD_SECRET "$(hex 32)"
gen WEBSITE_SSO_SECRET "$(hex 32)"
gen WEBHOOK_SIGNING_SECRET "$(hex 32)"
# TOTP_ENC_KEY: để trống thì mã 2 lớp dùng JWT_SECRET. Chỉ sinh khi tạo mới (đổi sau khi đã có người bật 2 lớp thì họ không đăng nhập được)
[ -n "$FROM" ] || gen TOTP_ENC_KEY "$(hex 32)"
[ -n "$(get SEED_ADMIN_PASSWORD)" ] || [ -n "$FROM" ] || gen SEED_ADMIN_PASSWORD "$(hex 9)Aa1!"

echo "== Địa chỉ, HTTPS"
set_kv SITE_ADDRESS "$PMS"
set_kv PUBLIC_WEB_URL "https://$PMS"
set_kv COOKIE_SECURE 1
set_kv CADDY_TLS ""
# HSTS bật sau khi kiểm tra https chạy ổn (README bước 9)
[ -n "$(get HSTS_MAX_AGE)" ] || set_kv HSTS_MAX_AGE 0
set_kv WEBSITE_ADDRESS "$SITE, www.$SITE"
set_kv SITE_URL "https://$SITE"
set_kv SITE_PMS_URL "https://$PMS"
set_kv WEBSITE_ADMIN_URL ""
set_kv DEMO_SITE_ADDRESS "demo.$PMS"
set_kv DEMO_PUBLIC_URL "https://demo.$PMS"
set_kv HTTP_PORT 80
set_kv HTTPS_PORT 443
set_kv TRUST_PROXY 1

echo "== Thư mục dữ liệu ($DATA), sao lưu, PITR"
set_kv BACKUP_DIR "$DATA/backups"
set_kv WAL_ARCHIVE_DIR "$DATA/wal-archive"
set_kv MEDIA_DIR "$DATA/media"
set_kv SITE_MEDIA_DIR "$DATA/site-media"
set_kv CONTINGENCY_DIR "$DATA/contingency"
set_kv PG_ARCHIVE_MODE on

echo "== Bảo mật đăng nhập"
# Bắt buộc 2 lớp cho vai trò có quyền lớn (máy chủ mở ra Internet). Người chưa bật chỉ vào được trang tài khoản để bật.
[ -n "$(get MFA_ENFORCE_ROLES)" ] || set_kv MFA_ENFORCE_ROLES "ADMIN,MANAGER,ACCOUNTANT"
# Nhân viên lễ tân, F&B, spa chỉ thu chi được trong mạng cơ sở (khai dải IP trên trang Bảo mật)
[ -n "$(get ONPREM_ROLES)" ] || set_kv ONPREM_ROLES "FRONT_OFFICE,FNB,SPA"

echo "== Docker compose: lớp phủ máy chủ + website"
set_kv COMPOSE_FILE "docker-compose.yml:docker-compose.server.yml"
prof="$(get COMPOSE_PROFILES)"; [ -n "$prof" ] || set_kv COMPOSE_PROFILES "site"

# máy cũ Windows: các biến chỉ dùng ở LAN
sed -i "/^WEBSITE_LAN_PORT=/d" "$tmp"

install -m 600 "$tmp" .env
rm -f "$tmp"
echo
echo "Đã ghi deploy/.env (quyền 600). Tóm tắt (không có giá trị bí mật):"
grep -E '^(SITE_ADDRESS|PUBLIC_WEB_URL|WEBSITE_ADDRESS|SITE_URL|SITE_PMS_URL|COOKIE_SECURE|BACKUP_DIR|PG_ARCHIVE_MODE|MFA_ENFORCE_ROLES|COMPOSE_FILE|COMPOSE_PROFILES|OFFSITE_REMOTE)=' .env | sed 's/^/  /'
missing=""
for k in SMTP_URL SEPAY_WEBHOOK_API_KEY VIETQR_ACCOUNT_NO ALERT_WEBHOOK_URL OFFSITE_REMOTE; do
  grep -qE "^$k=.+" .env || missing="$missing $k"
done
[ -z "$missing" ] || echo "Còn trống (điền sau, xem README bước 8):$missing"
echo
echo "CẤT NGOÀI MÁY CHỦ (trình quản lý mật khẩu): GUEST_PII_ENC_KEY, TOTP_ENC_KEY, JWT_SECRET. Xem bằng:"
echo "  grep -E '^(GUEST_PII_ENC_KEY|TOTP_ENC_KEY|JWT_SECRET)=' $(pwd)/.env"
