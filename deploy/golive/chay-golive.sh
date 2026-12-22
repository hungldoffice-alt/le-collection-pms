#!/bin/sh
# Chạy một lệnh của image API trên CSDL go-live (lcpms_golive) thay vì CSDL đang chạy (lcpms). Xem README.md.
#   docker compose run --rm --no-deps -v "${PWD}/golive:/golive" -w /app/packages/db --entrypoint sh api /golive/chay-golive.sh <lệnh...>
set -eu
case "$DATABASE_URL" in */lcpms\?*) ;; *) echo "DATABASE_URL không trỏ CSDL lcpms, dừng"; exit 1 ;; esac
DATABASE_URL="$(printf '%s' "$DATABASE_URL" | sed 's#/lcpms?#/'"${GOLIVE_DB:-lcpms_golive}"'?#')"
export DATABASE_URL
exec "$@"
