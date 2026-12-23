-- 固定した対象者ごとに1行。登録と取り下げはタスク単位の単一文で実行。
CREATE TABLE IF NOT EXISTS group_tasks (
  shop_code TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  creator TEXT NOT NULL,
  body TEXT NOT NULL,
  due_day TEXT NOT NULL,
  done_at TEXT,
  marks TEXT NOT NULL DEFAULT '[]',
  cancelled_at TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(shop_code,id,actor_id)
);
