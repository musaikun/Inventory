-- 引き継ぎ先。辞退後は元担当の確認まで宛先を保持する。
ALTER TABLE tasks ADD COLUMN handoff_to TEXT;
ALTER TABLE tasks ADD COLUMN handoff_declined INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER IF NOT EXISTS clear_task_handoff
AFTER UPDATE OF assignee_id, assign_mode, done_at, deleted_at, visibility, category ON tasks
WHEN NEW.handoff_to IS NOT NULL AND
 (NEW.assignee_id IS NOT OLD.assignee_id OR NEW.assign_mode IS NOT 'person'
  OR NEW.done_at IS NOT NULL OR NEW.deleted_at IS NOT NULL
  OR NEW.visibility IS NOT NULL OR NEW.category IS 'event')
BEGIN
  UPDATE tasks SET handoff_to=NULL, handoff_declined=0 WHERE id=NEW.id AND shop_code=NEW.shop_code;
END;
