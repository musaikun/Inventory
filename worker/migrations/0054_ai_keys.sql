-- AI 用の鍵（MCP の入口・docs/mcp-server.md・proposals 2026-12-11）。
-- 店の管理者が発行し、Claude などの AI に貼る。ログインのトークンとは別で、渡すのは選んだ道具（scopes）だけ。
--   key_hash    … 鍵そのものは置かない（"h1:" + SHA-256。auth_tokens と同じ形）
--   scopes_json … ["read","money","tasks.add"] のうち選んだもの（read は常に入る）
--   win_start・win_count … 1分ごとの回数の上限（aiKeys.ts の AI_KEY_CALLS_PER_MIN）
--   revoked_at  … 取り消した時刻。取り消した鍵は通さない（行は残し、変更履歴の「誰が」を読めるようにする）
--   client_id   … OAuth の「許可する」でつないだ AI のアプリ（oauth_clients）。手で発行した鍵は NULL
-- OAuth（Claude・ChatGPT などの「つなぐ」→ pantops の「許可する」。oauth.ts）:
--   oauth_clients  … AI のアプリが自分で登録する（RFC 7591）。店に結び付かない。最後に使ってから30日で消す
--   oauth_requests … 許可を待つ要求と、許可したあとの1回だけ使える code（ハッシュ）。10分で切れる
--   oauth_tokens   … 渡したアクセストークン（1時間）とリフレッシュトークン（30日・使うたびに替える）のハッシュ。
--                    どれも ai_keys の1行に結び付き、その行を取り消せば全部通らなくなる
-- ロールバック: 旧 Worker はこれらの表を読まない（/mcp と /oauth が無いだけ）。DROP TABLE で戻せる。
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
  client_id    TEXT,
  win_start    INTEGER NOT NULL DEFAULT 0,
  win_count    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ai_keys_shop ON ai_keys (shop_code);

CREATE TABLE IF NOT EXISTS oauth_clients (
  client_id          TEXT PRIMARY KEY,
  client_name        TEXT NOT NULL,
  redirect_uris_json TEXT NOT NULL,
  created_at         TEXT NOT NULL,
  last_used_at       TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS oauth_requests (
  id             TEXT PRIMARY KEY,
  client_id      TEXT NOT NULL,
  redirect_uri   TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  state          TEXT,
  scopes_json    TEXT NOT NULL,
  expires_at     INTEGER NOT NULL,
  shop_code      TEXT,
  key_id         TEXT,
  code_hash      TEXT UNIQUE,
  used_at        TEXT
);
CREATE INDEX IF NOT EXISTS idx_oauth_requests_shop ON oauth_requests (shop_code);
CREATE TABLE IF NOT EXISTS oauth_tokens (
  token_hash TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  key_id     TEXT NOT NULL REFERENCES ai_keys(id),
  shop_code  TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_shop ON oauth_tokens (shop_code);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_key ON oauth_tokens (key_id);
