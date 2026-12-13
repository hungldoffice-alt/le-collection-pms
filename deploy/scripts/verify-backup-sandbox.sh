#!/usr/bin/env bash
# Phase 60: diễn tập khôi phục KHÔNG phá dữ liệu, trong một container PostgreSQL tạm (không mở cổng, không nối mạng),
# rồi xoá sạch container và volume tạm. Không đụng container / CSDL đang chạy.
# Chạy trên máy chủ, trong thư mục deploy/ (Windows: Git Bash hoặc WSL):
#   bash scripts/verify-backup-sandbox.sh                          # bản pg_dump mới nhất trong BACKUP_DIR
#   bash scripts/verify-backup-sandbox.sh --dump backups/lcpms-20261212-0200.dump
#   bash scripts/verify-backup-sandbox.sh --pitr                   # base backup mới nhất + WAL, phát lại đến hết WAL
#   bash scripts/verify-backup-sandbox.sh --pitr --target "2026-12-12 15:30:00+07"
# Mã thoát 0 = khôi phục được và qua kiểm tra; khác 0 = có lỗi (in lý do).
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash trên Windows: không đổi đường dẫn /var/... của container

cd "$(dirname "$0")/.."
env_get() { [ -f .env ] && sed -n "s/^$1=//p" .env | tail -n1 | tr -d '\r' || true; }
BACKUP_DIR="${BACKUP_DIR:-$(env_get BACKUP_DIR)}"; BACKUP_DIR="${BACKUP_DIR:-./backups}"
WAL_DIR="${WAL_ARCHIVE_DIR:-$(env_get WAL_ARCHIVE_DIR)}"; WAL_DIR="${WAL_DIR:-./wal-archive}"
IMAGE="${PG_IMAGE:-postgres:16}"
MODE=dump; FILE=""; TARGET=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dump) MODE=dump; FILE="${2:?}"; shift 2 ;;
    --pitr) MODE=pitr; shift ;;
    --target) TARGET="${2:?}"; shift 2 ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) echo "Tham số lạ: $1"; exit 64 ;;
  esac
done
hostpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else (cd "$1" && pwd); fi; }

ID="lcpms-verify-$(date +%Y%m%d%H%M%S)-$$"
VOL="$ID-data"
cleanup() { docker rm -f "$ID" >/dev/null 2>&1 || true; docker volume rm -f "$VOL" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM
docker volume create "$VOL" >/dev/null

PGU=postgres
psqlq() { docker exec "$ID" psql -U "$PGU" -d "${DB:-postgres}" -tAqc "$1"; }
wait_ready() {
  for _ in $(seq 1 180); do
    if docker exec "$ID" pg_isready -U postgres -q 2>/dev/null; then return 0; fi
    docker inspect -f '{{.State.Running}}' "$ID" 2>/dev/null | grep -q true || { docker logs --tail 30 "$ID" || true; echo "LỖI: PostgreSQL tạm đã dừng"; exit 3; }
    sleep 1
  done
  echo "LỖI: PostgreSQL tạm không sẵn sàng sau 3 phút"; exit 3
}

if [ "$MODE" = dump ]; then
  if [ -z "$FILE" ]; then FILE="$(ls -1t "$BACKUP_DIR"/lcpms-*.dump 2>/dev/null | head -n1 || true)"; fi
  [ -n "$FILE" ] && [ -f "$FILE" ] || { echo "Không thấy bản sao lưu trong $BACKUP_DIR"; exit 1; }
  if [ -f "$FILE.sha256" ]; then (cd "$(dirname "$FILE")" && sha256sum -c --quiet "$(basename "$FILE").sha256") || { echo "SAI mã SHA-256"; exit 2; }; fi
  SRC="$(hostpath "$(dirname "$FILE")")"; NAME="$(basename "$FILE")"
  echo "Bản pg_dump: $FILE"
  docker run -d --name "$ID" --network none -e POSTGRES_PASSWORD=verify -e POSTGRES_HOST_AUTH_METHOD=trust \
    -v "$VOL:/var/lib/postgresql/data" -v "$SRC:/restore:ro" "$IMAGE" >/dev/null
  wait_ready
  docker exec "$ID" createdb -U postgres lcpms
  docker exec "$ID" pg_restore -U postgres --no-owner --exit-on-error -d lcpms "/restore/$NAME"
  DB=lcpms
else
  BASE="$(ls -1d "$WAL_DIR"/base/2* 2>/dev/null | sort | tail -n1 || true)"
  [ -n "$BASE" ] && [ -f "$BASE/base.tar.gz" ] || { echo "Không thấy base backup trong $WAL_DIR/base (chạy base-backup.sh trước)"; exit 1; }
  (cd "$BASE" && sha256sum -c --quiet SHA256SUMS) || { echo "SAI mã SHA-256 base backup"; exit 2; }
  echo "Base backup: $BASE; WAL: $WAL_DIR/wal${TARGET:+; đến $TARGET}"
  B="$(hostpath "$BASE")"; W="$(hostpath "$WAL_DIR/wal")"
  # giải nén vào volume tạm bằng chính image postgres (đúng chủ sở hữu, chạy được trên Windows)
  docker run --rm -v "$VOL:/var/lib/postgresql/data" -v "$B:/base:ro" "$IMAGE" sh -ec '
    d=/var/lib/postgresql/data; rm -rf "$d"/* ; tar -xzf /base/base.tar.gz -C "$d"
    if [ -f /base/pg_wal.tar.gz ]; then tar -xzf /base/pg_wal.tar.gz -C "$d/pg_wal"; fi
    touch "$d/recovery.signal"; chown -R postgres:postgres "$d"; chmod 700 "$d"'
  RECOVERY=(-c "restore_command=cp /wal/%f %p" -c "recovery_target_action=promote" -c "archive_mode=off")
  [ -n "$TARGET" ] && RECOVERY+=(-c "recovery_target_time=$TARGET")
  docker run -d --name "$ID" --network none -v "$VOL:/var/lib/postgresql/data" -v "$W:/wal:ro" "$IMAGE" postgres "${RECOVERY[@]}" >/dev/null
  PGU="${PITR_DB_USER:-lcpms}" # chủ CSDL của cụm gốc (POSTGRES_USER)
  wait_ready
  for _ in $(seq 1 600); do [ "$(psqlq 'SELECT pg_is_in_recovery()' 2>/dev/null)" = f ] && break; sleep 1; done
  [ "$(psqlq 'SELECT pg_is_in_recovery()')" = f ] || { echo "LỖI: chưa phát lại xong WAL sau 10 phút"; exit 4; }
  [ "$(psqlq "SELECT count(*) FROM pg_database WHERE datname='lcpms'")" = 1 ] || { echo "LỖI: không thấy CSDL lcpms trong bản khôi phục"; exit 4; }
  DB=lcpms
  echo "Phát lại WAL xong lúc $(psqlq "SELECT to_char(now(),'YYYY-MM-DD HH24:MI:SS')"), giao dịch cuối: $(psqlq "SELECT coalesce(to_char(max(at) AT TIME ZONE 'Asia/Ho_Chi_Minh','DD/MM/YYYY HH24:MI:SS'),'—') FROM audit_logs")"
fi

echo "Kiểm tra bản khôi phục:"
fail=0
for t in properties rooms users guests reservations folios folio_lines payments gl_entries gl_lines audit_logs; do
  n="$(psqlq "SELECT count(*) FROM \"$t\"" 2>/dev/null || echo '?')"
  printf '  %-14s %s\n' "$t" "$n"; [ "$n" = '?' ] && fail=1
done
mig="$(psqlq "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL")"
bad="$(psqlq "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL")"
echo "  migration xong $mig, dở dang $bad"; [ "$bad" = 0 ] || fail=1
unbal="$(psqlq "SELECT count(*) FROM (SELECT entry_id FROM gl_lines GROUP BY entry_id HAVING sum(debit) <> sum(credit)) x")"
echo "  bút toán lệch Nợ/Có: $unbal"; [ "$unbal" = 0 ] || fail=1
dup="$(psqlq "SELECT count(*) FROM (SELECT room_id, night FROM room_nights GROUP BY 1,2 HAVING count(*) > 1) x")"
echo "  đêm phòng trùng: $dup"; [ "$dup" = 0 ] || fail=1
# Phase 179: thêm các kiểm tra toàn vẹn dùng chung (backup/integrity-checks.sql)
if [ -f backup/integrity-checks.sql ]; then
  while IFS='|' read -r name bad; do
    [ -n "$name" ] || continue
    printf '  %-28s %s\n' "$name" "$bad"
    case "$name" in warn_*) ;; *) [ "$bad" = 0 ] || fail=1 ;; esac
  done < <(docker exec -i "$ID" psql -U "$PGU" -d "${DB:-postgres}" -tA -F '|' < backup/integrity-checks.sql)
fi
[ "$fail" = 0 ] || { echo "LỖI: bản khôi phục không qua kiểm tra"; exit 5; }
echo "Diễn tập khôi phục OK ($MODE). Container và volume tạm sẽ được xoá."
