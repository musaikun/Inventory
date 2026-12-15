-- 棚卸の操作ログ（session_audit・0017）を書き換えられないようにする（REC-002）。
--   中身（誰が・何を・いくつ・いつ）の UPDATE をトリガーで止める。
--   item_id だけは除く（品目の ID を後から埋める itemIdBackfill.js が書く。記録の中身ではない）。
-- 削除は今まで通りアプリ側で絞っている（完了・再開中の棚卸の記録は消さない。消せるのは
-- 完了していない棚卸の破棄・品目の一括削除・取込での明示の上書き・アカウント削除）。
-- ロールバック: DROP TRIGGER trg_session_audit_no_rewrite。旧 Worker は UPDATE しないので影響なし。
CREATE TRIGGER IF NOT EXISTS trg_session_audit_no_rewrite
BEFORE UPDATE OF id, shop_code, session_id, item_name, action, delta, total_qty, unit, entered_by, entered_by_id, at, created_at
ON session_audit
BEGIN
  SELECT RAISE(ABORT, 'session_audit is append-only');
END;
