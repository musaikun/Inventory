-- 招待のときに権限を選ぶ（User 2026-12-02・モック https://claude.ai/artifact/BVynCT6tmqVzc3B5nyPdKG）。
-- 肩書き（アルバイト・社員）はやめ、招待で選んだ権限のまとまり（groups）を参加した人に引き継ぐ。
--   staff_invites.groups_json … ["inventory","tasks",…]。NULL＝古い端末からの招待（参加した人は従来どおり在庫管理とタスク管理）
--   idx_staff_invites_open    … このマイグレーションの印（使われていない招待を店ごとに引く）
-- ロールバック: 旧 Worker は列を読まない（招待の権限が既定に戻るだけ）。
ALTER TABLE staff_invites ADD COLUMN groups_json TEXT;
CREATE INDEX IF NOT EXISTS idx_staff_invites_open ON staff_invites (shop_code, expires_at) WHERE used_at IS NULL;
