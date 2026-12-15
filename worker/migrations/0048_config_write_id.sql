-- 設定の保存ごとの印（CAP-001 の直し・2026-12-03）。
--   store_configs.write_id … 差分の保存（handleConfigPatch）が書いた印（保存ごとに新しい UUID）。
--   同じ batch の品目ごとの行・変更の記録は「この印が書けたとき」だけ効かせる。
--   これまでの「版＋時刻」では、同じミリ秒に重なった2つの保存で、負けた方の品目ごとの行まで書かれることがあった。
-- 適用は Worker の更新より先でも後でもよい（列が無ければ Worker は版＋時刻で確かめる）。
-- ロールバック: 列を残したまま旧 Worker へ戻せる（読まない）。
ALTER TABLE store_configs ADD COLUMN write_id TEXT;
-- このマイグレーションの印（scripts/migrate.sh）
CREATE INDEX IF NOT EXISTS idx_store_configs_write_id ON store_configs (shop_code, write_id);
