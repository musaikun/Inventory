-- 毎時の定期処理が表を丸ごと読まないための索引（2026-12-03・スケーラビリティ点検 data-model-design.md §5.3）
--   idx_tasks_open_progress … 進み具合の催促（remindStaleProgress）。進行中で済んでいない・消していないやることだけ
--   idx_tasks_open_kind     … 参加申請の催促（remindJoinTasks）。済んでいない・消していないやることを種類で
--   idx_work_sessions_seen_all … 出勤の記録の掃除（cleanupStaffRecords）。店をまたいで古いものを消す
-- どれも読み方を変えるだけ。rollback は索引を残したまま Worker を戻せばよい（DROP INDEX でも可）。
CREATE INDEX IF NOT EXISTS idx_tasks_open_progress ON tasks (progress) WHERE progress IS NOT NULL AND done_at IS NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_open_kind ON tasks (kind, reminded_at) WHERE done_at IS NULL AND deleted_at IS NULL;
-- scripts/migrate.sh の適用済みの印（最後に作る）
CREATE INDEX IF NOT EXISTS idx_work_sessions_seen_all ON work_sessions (last_seen_at);
