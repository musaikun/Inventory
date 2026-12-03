-- ログインのトークンを入れ替える（SEC-006・User決定 2026-12-03「これも強化」）。
-- 使っている端末のトークンは1日ごとに新しいものへ替わり、古いものは数分だけ使える。
-- 入れ替え済みの古いトークンがその後に使われたら（盗まれた値が使われた・または入れ替えの返事を受け取れなかった）、
-- 同じ流れ（family）のトークンをすべて取り消す。
--   family      … 最初に発行したトークンのハッシュ（入れ替えても同じ）。NULL の古い行は自分の token を family とみなす
--   replaced_at … 新しいトークンへ入れ替えた時刻
--   replaced_by … 入れ替え先のハッシュ（同時に2回入れ替えないための印）
ALTER TABLE auth_tokens ADD COLUMN family TEXT;
ALTER TABLE auth_tokens ADD COLUMN replaced_at TEXT;
ALTER TABLE auth_tokens ADD COLUMN replaced_by TEXT;
CREATE INDEX IF NOT EXISTS idx_auth_tokens_family ON auth_tokens (family);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_expires ON auth_tokens (expires_at);
