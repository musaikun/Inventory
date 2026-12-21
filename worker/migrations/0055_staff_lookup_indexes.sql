-- 全店の表を毎回全部読んでいた2つの読み方に索引を足す（CF-001 #8・EXPLAIN QUERY PLAN で SCAN が出た）。
--   staff.pending_key_hash … GET /staff/pending（ログイン前。承認を待つ端末が繰り返し聞きに来る・staffHandler.ts の handleStaffPending）
--   auth_tokens.staff_id   … スタッフを止める・権限を変えるときにそのスタッフのトークンを消す（staffHandler.ts の dropTokens）
-- 読む結果は変わらない。ロールバック: DROP INDEX idx_staff_pending_key; DROP INDEX idx_auth_tokens_staff;
CREATE INDEX IF NOT EXISTS idx_staff_pending_key ON staff (pending_key_hash);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_staff ON auth_tokens (staff_id);
