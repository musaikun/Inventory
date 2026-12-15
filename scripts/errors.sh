#!/usr/bin/env bash
# 集めたエラー（OBS-001・client_errors）を読む。読むだけ（書き換えない）。
#   ./scripts/errors.sh            … 直近7日、回数の多い順に30件
#   ./scripts/errors.sh 1          … 今日だけ
#   DB_NAME=inventory-store-pro-review ./scripts/errors.sh
# 認証は migrate.sh と同じ（npx wrangler login 済み、または CLOUDFLARE_API_TOKEN）
set -euo pipefail
cd "$(dirname "$0")/../worker"
DB_NAME="${DB_NAME:-inventory-store}"
DAYS="${1:-7}"
[[ "$DAYS" =~ ^[0-9]+$ ]] || { echo "日数は数で"; exit 1; }
npx wrangler d1 execute "$DB_NAME" --remote --command "
  SELECT source, kind, SUM(count) AS n, COUNT(DISTINCT shop_code) AS shops, MAX(last_at) AS last, MAX(app_version) AS version,
         substr(message, 1, 120) AS message, path
  FROM client_errors WHERE day >= date('now', '-$DAYS days')
  GROUP BY fingerprint ORDER BY n DESC LIMIT 30"
