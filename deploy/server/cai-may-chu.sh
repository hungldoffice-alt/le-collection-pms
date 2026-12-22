#!/usr/bin/env bash
# Chuẩn bị VPS Ubuntu 22.04 / 24.04 cho Le Collection PMS (chạy MỘT LẦN, bằng root). Xem deploy/server/README.md bước 2.
#   bash cai-may-chu.sh                 # cài Docker, tường lửa, swap, cập nhật tự động, giờ VN, thư mục dữ liệu
#   bash cai-may-chu.sh --tat-mat-khau  # thêm: tắt đăng nhập SSH bằng mật khẩu (chỉ khi đã vào được bằng khoá SSH)
# Chạy lại được: bước nào đã làm thì bỏ qua.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Chạy bằng root (sudo bash $0)"; exit 1; }
. /etc/os-release
[ "${ID:-}" = ubuntu ] || echo "CẢNH BÁO: kịch bản viết cho Ubuntu, máy này là ${PRETTY_NAME:-?}"
DATA=/srv/lcpms-data
APP=/srv/lcpms

echo "== Giờ Việt Nam, gói cơ bản, cập nhật bảo mật tự động"
timedatectl set-timezone Asia/Ho_Chi_Minh
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get upgrade -yq
apt-get install -yq ca-certificates curl git ufw fail2ban unattended-upgrades jq
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "== Docker (kho chính thức của Docker)"
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -yq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker
# nhật ký container không làm đầy ổ (bổ sung cho giới hạn trong compose)
if [ ! -f /etc/docker/daemon.json ]; then
  echo '{"log-driver":"json-file","log-opts":{"max-size":"20m","max-file":"5"}}' > /etc/docker/daemon.json
  systemctl restart docker
fi

echo "== Swap (dựng Next.js cần nhiều RAM)"
if [ -z "$(swapon --show)" ]; then
  ram_gb=$(( $(awk '/MemTotal/ {print $2}' /proc/meminfo) / 1024 / 1024 ))
  size=4; [ "$ram_gb" -ge 16 ] && size=2
  fallocate -l "${size}G" /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== Tường lửa: chỉ SSH, 80, 443"
# Docker tự mở cổng đã publish (chỉ 80, 443 theo docker-compose.server.yml); CSDL, Redis không publish ra ngoài
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow OpenSSH >/dev/null
# Nhà cung cấp có thể đổi cổng SSH (vd iNET): mở đúng cổng sshd đang nghe, tránh tự khoá mình ngoài
for p in $(sshd -T 2>/dev/null | awk '$1=="port"{print $2}'); do ufw allow "$p/tcp" >/dev/null; done
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow 443/udp >/dev/null
ufw --force enable >/dev/null
ufw status | sed -n '1,12p'

echo "== Chặn dò mật khẩu SSH (fail2ban)"
cat > /etc/fail2ban/jail.d/sshd.local <<'EOF'
[sshd]
enabled = true
maxretry = 5
findtime = 10m
bantime = 1h
EOF
systemctl enable --now fail2ban >/dev/null
systemctl restart fail2ban

if [ "${1:-}" = "--tat-mat-khau" ]; then
  if [ -s /root/.ssh/authorized_keys ] || ls /home/*/.ssh/authorized_keys >/dev/null 2>&1; then
    printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > /etc/ssh/sshd_config.d/10-lcpms.conf
    systemctl reload ssh 2>/dev/null || systemctl reload sshd
    echo "Đã tắt đăng nhập SSH bằng mật khẩu (chỉ còn khoá SSH)."
  else
    echo "CHƯA tắt mật khẩu SSH: chưa có khoá SSH nào trong authorized_keys (tắt bây giờ sẽ khoá chính mình ở ngoài)."
  fi
fi

echo "== Thư mục dữ liệu ($DATA) và mã nguồn ($APP)"
mkdir -p "$DATA"/{backups,wal-archive,media,site-media,contingency,import}
chown 999:999 "$DATA/wal-archive"   # postgres trong container ghi WAL
chown 1000:1000 "$DATA"/{media,site-media,contingency}   # api, web, site chạy bằng user node (uid 1000)
chmod 700 "$DATA" "$DATA/import"
if [ ! -d "$APP/.git" ]; then
  echo "Chưa có mã nguồn ở $APP. Kho GitHub là riêng tư: xem README bước 3 (khoá triển khai chỉ đọc), rồi:"
  echo "  git clone git@github.com:hungldoffice-alt/le-collection-pms.git $APP"
fi

echo "== Lịch: bản gốc PITR mỗi Chủ nhật 03:00, diễn tập khôi phục ngày 1 hằng tháng 04:00"
cat > /etc/cron.d/lcpms <<EOF
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
0 3 * * 0 root cd $APP/deploy && docker compose exec -T postgres sh /scripts/base-backup.sh >> /var/log/lcpms-base-backup.log 2>&1
0 4 1 * * root cd $APP/deploy && docker compose exec -T backup sh /scripts/verify-restore.sh >> /var/log/lcpms-verify-restore.log 2>&1
EOF
chmod 644 /etc/cron.d/lcpms

echo
echo "XONG. Docker $(docker --version | cut -d' ' -f3 | tr -d ,), compose $(docker compose version --short)."
echo "Bước tiếp: README bước 3 (lấy mã nguồn) và bước 4 (deploy/server/chuan-bi-env.sh)."
