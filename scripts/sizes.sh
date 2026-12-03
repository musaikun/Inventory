#!/usr/bin/env bash
# 店ごとのデータの大きさを測る（CAP-001）。読むだけ（書き換えない）。
#   ./scripts/sizes.sh             … 設定の大きい順に20店（店舗コードは先頭2文字だけ）
#   DB_NAME=inventory-store-pro-review ./scripts/sizes.sh
# 認証は migrate.sh と同じ（npx wrangler login 済み、または CLOUDFLARE_API_TOKEN）
# 目安: 塊（config_kib）は 1.5MB・組み立てた全体は 3MB まで（CAP-001）。split=1 の店は品目の表が item_rows にある（migration 0046 の後）。
set -euo pipefail
cd "$(dirname "$0")/../worker"
DB_NAME="${DB_NAME:-inventory-store}"
npx wrangler d1 execute "$DB_NAME" --remote --command "
  SELECT substr(c.shop_code, 1, 2) || '…' AS shop,
         length(CAST(c.config_json AS BLOB)) / 1024 AS config_kib,
         json_array_length(c.config_json, '$.order') AS items,
         c.items_split AS split,
         (SELECT COUNT(*) FROM store_config_items r WHERE r.shop_code = c.shop_code) AS item_rows,
         (SELECT SUM(length(CAST(r.data_json AS BLOB))) / 1024 FROM store_config_items r WHERE r.shop_code = c.shop_code) AS item_rows_kib,
         (SELECT length(CAST(i.inventory_json AS BLOB)) / 1024 FROM store_inventory i WHERE i.shop_code = c.shop_code) AS inventory_kib,
         (SELECT COUNT(*) FROM tasks t WHERE t.shop_code = c.shop_code) AS tasks,
         (SELECT COUNT(*) FROM inventory_lines l WHERE l.shop_code = c.shop_code) AS lines
  FROM store_configs c ORDER BY config_kib DESC LIMIT 20"
npx wrangler d1 execute "$DB_NAME" --remote --command "
  SELECT 'store_configs' AS t, COUNT(*) AS rows, SUM(length(CAST(config_json AS BLOB))) / 1048576 AS mib FROM store_configs
  UNION ALL SELECT 'store_config_items', COUNT(*), SUM(length(CAST(data_json AS BLOB))) / 1048576 FROM store_config_items
  UNION ALL SELECT 'store_inventory', COUNT(*), SUM(length(CAST(inventory_json AS BLOB))) / 1048576 FROM store_inventory
  UNION ALL SELECT 'inventory_lines', COUNT(*), NULL FROM inventory_lines
  UNION ALL SELECT 'change_log', COUNT(*), NULL FROM change_log
  UNION ALL SELECT 'tasks', COUNT(*), NULL FROM tasks"
