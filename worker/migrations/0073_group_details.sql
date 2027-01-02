-- UX-001: 自分のみの終わりの時刻と、複数人（全員完了）の時刻・メモ・サブタスク
-- group_tasks.ticks_json は、その人が済ませたサブタスクの id（["id"]）。1人ずつ付ける
ALTER TABLE personal_tasks ADD COLUMN end_time TEXT;
ALTER TABLE group_tasks ADD COLUMN due_time TEXT;
ALTER TABLE group_tasks ADD COLUMN end_time TEXT;
ALTER TABLE group_tasks ADD COLUMN note TEXT;
ALTER TABLE group_tasks ADD COLUMN steps_json TEXT;
ALTER TABLE group_tasks ADD COLUMN ticks_json TEXT;
ALTER TABLE group_rules ADD COLUMN due_time TEXT;
ALTER TABLE group_rules ADD COLUMN end_time TEXT;
ALTER TABLE group_rules ADD COLUMN note TEXT;
ALTER TABLE group_rules ADD COLUMN steps_json TEXT;
CREATE INDEX IF NOT EXISTS idx_group_tasks_time ON group_tasks(shop_code, due_time);
