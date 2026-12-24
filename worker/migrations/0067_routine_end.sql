-- UX-001: 定期の終了日（この日までは出す。NULL＝終わりなし）と、担当者のスキップを許すか（初めは許す）
ALTER TABLE checklists ADD COLUMN end_date TEXT;
ALTER TABLE checklists ADD COLUMN allow_skip INTEGER NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS idx_checklists_end ON checklists(shop_code, end_date) WHERE end_date IS NOT NULL;
