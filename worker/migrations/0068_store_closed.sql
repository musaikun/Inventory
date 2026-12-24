-- UX-001: 店の休業日（1店1行。曜日は「この日から」つきで残し、過ぎた日の見え方を変えない）と、休業日にも出す定期の印
CREATE TABLE IF NOT EXISTS store_closed (
  shop_code TEXT NOT NULL PRIMARY KEY,
  body_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
ALTER TABLE checklists ADD COLUMN on_closed INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_checklists_closed ON checklists(shop_code) WHERE on_closed = 1;
