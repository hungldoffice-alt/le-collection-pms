#!/usr/bin/env bash
# Kiểm tra máy chủ sau khi cài / cập nhật (chỉ đọc). Xem deploy/server/README.md bước 7.
#   bash deploy/server/kiem-tra.sh
set -u
cd "$(dirname "$0")/.." || exit 1
. ./server/doc-env.sh .env
ok=0; bad=0
pass() { echo "  ĐẠT  $1"; ok=$((ok+1)); }
fail() { echo "  LỖI  $1"; bad=$((bad+1)); }
warn() { echo "  NHẮC $1"; }
# Lấy tên miền từ PUBLIC_WEB_URL/SITE_URL (SITE_ADDRESS có thể là "http://..." khi chạy chung sau Caddy khác)
PMS="${PUBLIC_WEB_URL#https://}"; PMS="${PMS%%/*}"; SITE="${SITE_URL#https://}"; SITE="${SITE%%/*}"

echo "== Dịch vụ"
for s in postgres redis api web caddy backup site; do
  st="$(docker compose ps --format '{{.Service}} {{.State}} {{.Health}}' 2>/dev/null | awk -v s="$s" '$1==s {print $2, $3}')"
  case "$st" in running\ healthy|running\ ) pass "$s $st" ;; *) fail "$s: ${st:-không chạy}" ;; esac
done

echo "== HTTPS và tên miền"
for host in "$PMS" "$SITE"; do
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "https://$host/" || echo 000)"
  [ "$code" != 000 ] && [ "$code" -lt 500 ] && pass "https://$host trả $code" || fail "https://$host không vào được ($code): DNS đã trỏ về máy này chưa? docker compose logs caddy"
  issuer="$(echo | openssl s_client -servername "$host" -connect "$host:443" 2>/dev/null | openssl x509 -noout -issuer 2>/dev/null)"
  case "$issuer" in *"Let's Encrypt"*|*ZeroSSL*|*Google*) pass "chứng chỉ công khai ($host)" ;; *) fail "chứng chỉ $host: ${issuer:-không đọc được}" ;; esac
done
h="$(curl -s --max-time 10 "https://$PMS/api/health")"
echo "$h" | grep -q '"status":"ok"' && pass "/api/health ok" || fail "/api/health: ${h:0:200}"
code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "http://$PMS/")"
[ "$code" = 308 ] || [ "$code" = 301 ] && pass "http tự chuyển sang https" || warn "http trả $code"
code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -X POST "https://$PMS/api/webhooks/sepay")"
case "$code" in 401|503) pass "webhook SePay mở từ Internet ($code = chưa có khoá hoặc chưa cấu hình, đúng)" ;; *) warn "webhook SePay trả $code" ;; esac

echo "== Cổng mở ra ngoài (chỉ SSH, 80, 443)"
ssh_ports="$(sshd -T 2>/dev/null | awk '$1=="port"{print $2}' | paste -sd'|')"
extra="$(ss -tlnH | awk '{print $4}' | grep -vE '(127\.[0-9.]+|\[::1\]|%lo):' | grep -oE '[0-9]+$' | sort -u | grep -vxE "22|80|443${ssh_ports:+|$ssh_ports}" | paste -sd' ')"
[ -z "$extra" ] && pass "không mở cổng khác" || fail "cổng lạ đang mở: $extra"
ufw status 2>/dev/null | grep -q "Status: active" && pass "tường lửa ufw bật" || fail "ufw chưa bật"

echo "== Bảo mật cấu hình"
[ "$(stat -c %a .env)" = 600 ] && pass ".env quyền 600" || fail ".env phải chmod 600"
[ "${COOKIE_SECURE:-0}" = 1 ] && pass "cookie Secure" || fail "COOKIE_SECURE phải là 1"
[ -n "${MFA_ENFORCE_ROLES:-}" ] && pass "bắt buộc 2 lớp: $MFA_ENFORCE_ROLES" || fail "MFA_ENFORCE_ROLES trống"
[ "${HSTS_MAX_AGE:-0}" != 0 ] && pass "HSTS bật" || warn "HSTS chưa bật (README bước 9)"
grep -rl "GUEST_PII_ENC_KEY" "${BACKUP_DIR:-./backups}" 2>/dev/null | head -1 | grep -q . && fail "có tệp chứa khoá trong thư mục sao lưu" || pass "khoá mã hoá không nằm trong thư mục sao lưu"
grep -q '^PasswordAuthentication no' /etc/ssh/sshd_config.d/*.conf 2>/dev/null && pass "SSH chỉ dùng khoá" || warn "SSH còn cho đăng nhập mật khẩu (cai-may-chu.sh --tat-mat-khau)"

echo "== Sao lưu"
last="$(ls -1t "${BACKUP_DIR:-./backups}"/lcpms-2*.dump 2>/dev/null | head -1)"
if [ -n "$last" ] && [ -n "$(find "$last" -mmin -1600)" ]; then pass "bản sao lưu trong 26 giờ: $(basename "$last")"; else fail "chưa có bản sao lưu trong 26 giờ (docker compose exec backup sh /scripts/backup.sh now)"; fi
[ "${PG_ARCHIVE_MODE:-off}" = on ] && pass "PITR bật" || fail "PITR tắt"
if [ -n "${OFFSITE_REMOTE:-}" ]; then
  s="$(cat "${BACKUP_DIR:-./backups}/.status/offsite.json" 2>/dev/null)"
  echo "$s" | grep -q '"ok":true' && pass "bản ngoài máy: $(echo "$s" | sed 's/.*"detail":"\([^"]*\)".*/\1/')" || fail "bản ngoài máy lỗi: ${s:0:200}"
else
  fail "chưa có bản sao ngoài máy (OFFSITE_REMOTE, README bước 8)"
fi

echo "== Dữ liệu"
docker compose exec -T postgres psql -U lcpms -d lcpms -At -F ' ' -c "select 'ngày kinh doanh', string_agg(id||'='||business_date, ', ' order by id) from properties" -c "select 'đặt phòng', status, count(*) from reservations group by status order by 2" -c "select 'tài khoản đang mở', count(*) from users where is_active and locked_at is null" 2>&1 | sed 's/^/  /'

echo
echo "Kết quả: $ok đạt, $bad lỗi."
[ "$bad" = 0 ]
