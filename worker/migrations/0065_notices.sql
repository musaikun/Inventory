-- UX-001: 店のお知らせ（完了の操作は無い）。取り下げても行は残す。読んだ人は notice_reads
CREATE TABLE IF NOT EXISTS notices (
  shop_code TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_by_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  removed_at TEXT,
  PRIMARY KEY (shop_code, id)
);
CREATE TABLE IF NOT EXISTS notice_reads (
  shop_code TEXT NOT NULL,
  notice_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  read_at TEXT NOT NULL,
  PRIMARY KEY (shop_code, notice_id, actor_id)
);
CREATE INDEX IF NOT EXISTS idx_notices_recent ON notices (shop_code, created_at);
