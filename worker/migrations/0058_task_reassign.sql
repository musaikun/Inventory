-- 担当変更の要確認。本人ごとに最新の1件を保持し、変更履歴は change_log に残す。
CREATE TABLE IF NOT EXISTS task_reassign (
  shop_code TEXT NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  notice_at TEXT NOT NULL,
  PRIMARY KEY(shop_code, task_id, actor_id)
);
CREATE TRIGGER IF NOT EXISTS clear_task_reassign
AFTER UPDATE OF deleted_at, visibility, category ON tasks
WHEN NEW.deleted_at IS NOT NULL OR NEW.visibility IS NOT NULL OR NEW.category IS 'event'
BEGIN
  DELETE FROM task_reassign WHERE shop_code=NEW.shop_code AND task_id=NEW.id;
END;
