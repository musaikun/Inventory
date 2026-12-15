-- AI 用の鍵（MCP の入口・docs/mcp-server.md・proposals 2026-12-11）。
-- 店の管理者が発行し、Claude などの AI に貼る。ログインのトークンとは別で、渡すのは選んだ道具（scopes）だけ。
--   key_hash    … 鍵そのものは置かない（"h1:" + SHA-256。auth_tokens と同じ形）
--   scopes_json … ["read","money","tasks.add"] のうち選んだもの（read は常に入る）
--   win_start・win_count … 1分ごとの回数の上限（aiKeys.ts の AI_KEY_CALLS_PER_MIN）
--   revoked_at  … 取り消した時刻。取り消した鍵は通さない（行は残し、変更履歴の「誰が」を読めるようにする）
-- ロールバック: 旧 Worker はこの表を読まない（/mcp が無いだけ）。DROP TABLE ai_keys で戻せる。
CREATE TABLE IF NOT EXISTS ai_keys (
  id           TEXT PRIMARY KEY,
  shop_code    TEXT NOT NULL REFERENCES stores(shop_code),
  name         TEXT NOT NULL,
  key_hash     TEXT NOT NULL UNIQUE,
  scopes_json  TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  created_by   TEXT,
  last_used_at TEXT,
  revoked_at   TEXT,
  win_start    INTEGER NOT NULL DEFAULT 0,
  win_count    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ai_keys_shop ON ai_keys (shop_code);
