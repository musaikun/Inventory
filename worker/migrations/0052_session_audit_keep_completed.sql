-- 完了した棚卸の操作ログ（session_audit）を消せないようにする（REC-003）。
--   消せるのは次のときだけ:
--     - 店の削除（deletion_pending_at のある店）
--     - その棚卸がまだ完了していない（破棄・品目の一括削除で消す進行中の入力）。再開中（reopened_at）は完了の記録を持つので消せない
--     - 取込で作った棚卸（import_batch_id。取込の取り消しで消す）
--   取込で通常の棚卸を上書きしても、上書きされた棚卸の操作ログは残す（アプリ側でも消さない・記録帳に replace を足す）。
--   セッション行が無い操作ログ（上書きで行が消えたもの）も消せない。
-- ロールバック: DROP TRIGGER trg_session_audit_keep_completed。
CREATE TRIGGER IF NOT EXISTS trg_session_audit_keep_completed
BEFORE DELETE ON session_audit
WHEN NOT EXISTS (SELECT 1 FROM stores WHERE shop_code = OLD.shop_code AND deletion_pending_at IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM sessions s WHERE s.id = OLD.session_id AND s.shop_code = OLD.shop_code
      AND ((s.status <> 'completed' AND s.reopened_at IS NULL) OR s.import_batch_id IS NOT NULL)
  )
BEGIN
  SELECT RAISE(ABORT, 'session_audit of a completed stocktake is kept');
END;
