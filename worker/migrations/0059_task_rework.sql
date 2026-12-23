-- 依頼だけでは完了を解除しない。再対応の回数は再完了後も保持する。
ALTER TABLE tasks ADD COLUMN rework_by TEXT;
ALTER TABLE tasks ADD COLUMN rework_reason TEXT;
ALTER TABLE tasks ADD COLUMN reopen_count INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER IF NOT EXISTS clear_task_rework
AFTER UPDATE OF done_at, deleted_at ON tasks
WHEN OLD.rework_by IS NOT NULL AND (NEW.done_at IS NULL OR NEW.deleted_at IS NOT NULL)
BEGIN
  UPDATE tasks SET rework_by=NULL, rework_reason=NULL WHERE id=NEW.id AND shop_code=NEW.shop_code;
END;
