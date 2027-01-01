-- UX-001: 業務の期間。自分のみの「終わる日」（1回だけなら期間、繰り返しなら最後の日）と、全員完了の「始める日」（期限は due_day）
-- 全員完了の繰り返しの終わる日は group_rules.end_day（0069）をそのまま使う
ALTER TABLE personal_tasks ADD COLUMN end_day TEXT;
ALTER TABLE group_tasks ADD COLUMN start_day TEXT;
CREATE INDEX IF NOT EXISTS idx_personal_tasks_end ON personal_tasks(shop_code, actor_id, end_day);
