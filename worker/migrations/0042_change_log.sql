-- 変更の記録（AUDIT-001・User決定 2026-12-03「変更履歴は確り残す」）。
-- 業務・設定・チェック表・スタッフの変更を「誰が・いつ・何を・前→後」で1行ずつ残す。追記だけ。
--   seq           … 順番（サーバーが振る）
--   at            … サーバーの時刻（端末の時計は使わない）
--   actor_id/name … 変えた人（スタッフ ID か 'owner'・名前）
--   target        … task | config | checklist | staff
--   target_id     … 業務の ID・品目の ID（無ければ品目名）・チェック表の ID・スタッフの ID。設定全体は '*'
--   action        … create | edit | done | undo | delete | restore | mark | bulk など
--   changes_json  … { 項目: [前, 後] }（多すぎるときは件数だけ）
--   idx_change_log_target … このマイグレーションの印
-- 書き換え・削除はトリガーで止める（店の削除＝deletion_pending_at の店だけ消せる）。
-- ロールバック: 旧 Worker は表を読まない（記録が増えなくなるだけ）。
CREATE TABLE IF NOT EXISTS change_log (
  seq          INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_code    TEXT NOT NULL,
  at           TEXT NOT NULL,
  actor_id     TEXT,
  actor_name   TEXT,
  target       TEXT NOT NULL,
  target_id    TEXT NOT NULL,
  action       TEXT NOT NULL,
  changes_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_change_log_shop ON change_log (shop_code, seq);
CREATE INDEX IF NOT EXISTS idx_change_log_target ON change_log (shop_code, target, target_id, seq);

CREATE TRIGGER IF NOT EXISTS trg_change_log_no_update
BEFORE UPDATE ON change_log
BEGIN
  SELECT RAISE(ABORT, 'change_log is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_change_log_no_delete
BEFORE DELETE ON change_log
WHEN NOT EXISTS (SELECT 1 FROM stores WHERE shop_code = OLD.shop_code AND deletion_pending_at IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'change_log is append-only');
END;
