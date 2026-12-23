-- 既存の個人指定を引き受け扱いにしない。担当変更・削除時には引き受け元を消す。
-- ロールバック時は旧Workerに戻し、追加列は残せる。
ALTER TABLE tasks ADD COLUMN claimed_by TEXT;
CREATE TRIGGER IF NOT EXISTS clear_task_claim
AFTER UPDATE OF assign_mode, assignee_id, deleted_at ON tasks
WHEN NEW.claimed_by IS NOT NULL AND
 (NEW.assign_mode IS NOT 'person' OR NEW.assignee_id IS NOT NEW.claimed_by OR NEW.deleted_at IS NOT NULL)
BEGIN
  UPDATE tasks SET claimed_by = NULL WHERE id = NEW.id AND shop_code = NEW.shop_code;
END;
