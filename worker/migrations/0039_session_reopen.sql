-- 完了した棚卸を、続きから再開する（User決定 2026-11-30）
-- 完了は「その時点の棚卸の確定」（0016）。再開はそれを取り消して進行中へ戻す操作なので、
-- 取り消す前の完了（誰が・いつ・何件・合計・指紋・そのときの記録）を session_reopens に残し、消さない。
-- sessions.reopened_at: 再開している間だけ値を持つ（完了し直すと NULL）。再開中の棚卸を
--   破棄・一括削除・記録の削除から守る目印（status は 'active' に戻るため、status だけでは見分けられない）
-- sessions.reopen_as_of: 最初に完了した時刻。再開して入れた数は「この時点の在庫」として記録する
--   （論理在庫＝この棚卸＋それより後の入出庫・User決定 2026-11-30）。何度再開しても最初の値のまま
-- 適用は Worker の更新より先（Worker はこの列・表へ書く）。
-- rollback: 列は NULL 可・表は新規なので、残したまま Worker を戻せばよい（SQLite の DROP COLUMN は使わない）。
--   再開中のセッションが残っていると、古い Worker では破棄・一括削除から守られないので、戻す前に完了させる。
ALTER TABLE sessions ADD COLUMN reopened_at  TEXT;
ALTER TABLE sessions ADD COLUMN reopen_as_of TEXT;
CREATE TABLE IF NOT EXISTS session_reopens (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_code            TEXT NOT NULL,
  session_id           TEXT NOT NULL,
  reopened_at          TEXT NOT NULL,
  reopened_by          TEXT,
  reopened_by_id       TEXT,
  prev_completed_at    TEXT,
  prev_completed_by    TEXT,
  prev_completed_by_id TEXT,
  prev_item_count      INTEGER,
  prev_total_value     REAL,
  prev_fingerprint     TEXT,
  prev_snapshot_json   TEXT
);
-- scripts/migrate.sh の適用済みの印（sentinel）を兼ねる（最後に作る）
CREATE INDEX IF NOT EXISTS idx_session_reopens_session ON session_reopens (shop_code, session_id);
