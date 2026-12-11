#!/usr/bin/env bash
# E2E 用のローカル Worker を起動する（Miniflare: DO・D1・R2 をすべて手元で模擬）。
# 毎回まっさらな D1 から始める。前回の店舗やレート制限（登録は IP あたり 5 回）を持ち越さないため。
# 本番・preview の D1 には触れない（--local のみ）。
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE/../../worker"

STATE_DIR="${E2E_STATE_DIR:-$(cd .. && pwd)/e2e/.state}"
PORT="${E2E_WORKER_PORT:-8787}"

# 消してよいフォルダかを確かめてから空にする（DX-01）
"$HERE/clean-state.sh" "$STATE_DIR"
# migration は番号順に1つのファイルへつないで1回で当てる（1本ずつ wrangler を起動すると50本で約50秒かかった）
cat migrations/*.sql > "$STATE_DIR/all-migrations.sql"
npx wrangler d1 execute inventory-store --local --persist-to "$STATE_DIR" --file="$STATE_DIR/all-migrations.sql" >/dev/null

# 本番は新規登録を止めている（REGISTRATION_CLOSED）。E2E は店を作って試すので受け付ける
# 品目の設定の置き方は本番と同じ dual で通す（QA-08）。行へ分ける側（on）は npm run test:split で別に回す（CAP-001 段2）
exec npx wrangler dev --local --test-scheduled --persist-to "$STATE_DIR" --ip 127.0.0.1 --port "$PORT" --var REGISTRATION_CLOSED:0 --var CONFIG_SPLIT:"${E2E_CONFIG_SPLIT:-dual}"
