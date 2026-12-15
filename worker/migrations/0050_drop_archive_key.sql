-- 0050: 使っていない列 sessions.archive_key を消す（User 2026-12-06）。
--   0004 で「R2 に生の棚卸を置いたときの鍵」として作ったまま、読み書きするコードが一度も無かった。
-- 適用は Worker の更新より先でも後でもよい（どの版の Worker も触らない）。索引・trigger からも参照されていない。
-- ロールバック: ALTER TABLE sessions ADD COLUMN archive_key TEXT; で戻せる（値は元から空）。
--
-- scripts/migrate.sh は列が残っているときだけこれを当てる（apply_if_column_present）。
ALTER TABLE sessions DROP COLUMN archive_key;
