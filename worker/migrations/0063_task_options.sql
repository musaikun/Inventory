-- UX-001: 時刻の意味（by＝までに・from＝から・NULL＝今までの記録）と、登録した人への完了の通知（初めはオフ）
ALTER TABLE tasks ADD COLUMN time_mode TEXT;
ALTER TABLE tasks ADD COLUMN notify_done INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_tasks_notify_done ON tasks(shop_code) WHERE notify_done = 1;
