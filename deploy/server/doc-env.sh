# shellcheck shell=bash
# Đọc deploy/.env vào biến môi trường mà KHÔNG chạy nó như lệnh shell
# (giá trị có dấu cách, &, $ ... vẫn an toàn; bỏ ngoặc kép/đơn bao ngoài như docker compose).
# Dùng (đứng trong deploy/): . ./server/doc-env.sh .env
doc_env() {
  local line k v
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    [[ "$line" =~ ^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] || continue
    k="${BASH_REMATCH[1]}"; v="${BASH_REMATCH[2]}"
    if [[ "$v" =~ ^\"(.*)\"$ ]] || [[ "$v" =~ ^\'(.*)\'$ ]]; then v="${BASH_REMATCH[1]}"; fi
    export "$k=$v"
  done < "${1:-.env}"
}
doc_env "${1:-.env}"
