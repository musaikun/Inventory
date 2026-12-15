-- 毎時の操作ログの指紋（REC-004・auditSeal.js）が、完了から30日の棚卸だけを引くための索引。
-- 以前は完了した棚卸を毎回全部たどっていた。ロールバック: DROP INDEX idx_session_completions_completed。
CREATE INDEX IF NOT EXISTS idx_session_completions_completed ON session_completions (completed_at);
