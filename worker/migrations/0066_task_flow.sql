-- UX-001: 作業の開始・差し戻し・対応不要で終了・再対応の期限と回答・関係する予定。列は足すだけで、旧Workerに戻しても残せる。
ALTER TABLE tasks ADD COLUMN started_at TEXT;
ALTER TABLE tasks ADD COLUMN returned_by TEXT;
ALTER TABLE tasks ADD COLUMN returned_name TEXT;
ALTER TABLE tasks ADD COLUMN return_reason TEXT;
-- 対応不要で終了: done_at も入る（旧Workerと古い画面では「済み」に見える）。closed_at があるものは完了に数えない
ALTER TABLE tasks ADD COLUMN closed_at TEXT;
ALTER TABLE tasks ADD COLUMN close_reason TEXT;
-- 再対応: 依頼した時刻・期限・「対応不要」の回答・管理者への確認の依頼・期限超過を管理者へ知らせた時刻
ALTER TABLE tasks ADD COLUMN rework_at TEXT;
ALTER TABLE tasks ADD COLUMN rework_due TEXT;
ALTER TABLE tasks ADD COLUMN rework_answer TEXT;
ALTER TABLE tasks ADD COLUMN rework_escalated_at TEXT;
ALTER TABLE tasks ADD COLUMN rework_alerted_at TEXT;
-- 管理者が理由を付けて未完了に戻したとき、完了した本人に確かめてもらう
ALTER TABLE tasks ADD COLUMN reopen_to TEXT;
ALTER TABLE tasks ADD COLUMN reopen_reason TEXT;
-- 関係する予定（tasks の category='event'）
ALTER TABLE tasks ADD COLUMN plan_id TEXT;
CREATE INDEX IF NOT EXISTS idx_tasks_rework ON tasks(rework_at) WHERE rework_by IS NOT NULL;
CREATE TRIGGER IF NOT EXISTS clear_task_started
AFTER UPDATE OF assign_mode, assignee_id, done_at, deleted_at ON tasks
WHEN OLD.started_at IS NOT NULL AND NEW.started_at IS NOT NULL AND
 (NEW.assign_mode IS NOT OLD.assign_mode OR NEW.assignee_id IS NOT OLD.assignee_id
  OR NEW.done_at IS NOT NULL OR NEW.deleted_at IS NOT NULL)
BEGIN
  UPDATE tasks SET started_at=NULL WHERE id=NEW.id AND shop_code=NEW.shop_code;
END;
CREATE TRIGGER IF NOT EXISTS clear_task_returned
AFTER UPDATE OF assign_mode, assignee_id, done_at, deleted_at ON tasks
WHEN OLD.returned_by IS NOT NULL AND
 (NEW.assign_mode IS NOT OLD.assign_mode OR NEW.assignee_id IS NOT OLD.assignee_id
  OR NEW.done_at IS NOT NULL OR NEW.deleted_at IS NOT NULL)
BEGIN
  UPDATE tasks SET returned_by=NULL, returned_name=NULL, return_reason=NULL WHERE id=NEW.id AND shop_code=NEW.shop_code;
END;
CREATE TRIGGER IF NOT EXISTS clear_task_closed
AFTER UPDATE OF done_at ON tasks
WHEN NEW.closed_at IS NOT NULL AND NEW.done_at IS NULL
BEGIN
  UPDATE tasks SET closed_at=NULL, close_reason=NULL WHERE id=NEW.id AND shop_code=NEW.shop_code;
END;
CREATE TRIGGER IF NOT EXISTS clear_task_rework_flow
AFTER UPDATE OF rework_by ON tasks
WHEN OLD.rework_by IS NOT NULL AND NEW.rework_by IS NULL
BEGIN
  UPDATE tasks SET rework_at=NULL, rework_due=NULL, rework_answer=NULL, rework_escalated_at=NULL, rework_alerted_at=NULL
  WHERE id=NEW.id AND shop_code=NEW.shop_code;
END;
CREATE TRIGGER IF NOT EXISTS clear_task_reopen
AFTER UPDATE OF done_at, deleted_at ON tasks
WHEN NEW.reopen_to IS NOT NULL AND (NEW.done_at IS NOT NULL OR NEW.deleted_at IS NOT NULL)
BEGIN
  UPDATE tasks SET reopen_to=NULL, reopen_reason=NULL WHERE id=NEW.id AND shop_code=NEW.shop_code;
END;
