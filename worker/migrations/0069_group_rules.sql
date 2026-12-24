-- UX-001: 全員完了の繰り返し。決まりは1行、各回は誰かが付けたときに group_tasks へ対象者ぶんの行を作る（id は 決まりのid.日付）
CREATE TABLE IF NOT EXISTS group_rules (
  shop_code TEXT NOT NULL,
  id TEXT NOT NULL,
  creator TEXT NOT NULL,
  body TEXT NOT NULL,
  start_day TEXT NOT NULL,
  frequency TEXT NOT NULL,
  members_json TEXT NOT NULL,
  end_day TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(shop_code,id)
);
ALTER TABLE group_tasks ADD COLUMN rule_id TEXT;
CREATE INDEX IF NOT EXISTS idx_group_tasks_rule ON group_tasks(shop_code,rule_id,due_day);
