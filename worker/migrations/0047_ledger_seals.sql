-- 記録の封（REC-001・D-063）。変更の記録（change_log）を、店ごとにハッシュの鎖で封をする。
--   ledger_seals … 1行＝ある店の1回の封。毎時の定期処理が、前の封の後に増えた行をまとめて封にする
--     n          … 店ごとの封の番号（1から）
--     from_seq   … この封に入る行の範囲（from_seq より後〜upto_seq まで。その店の行だけ）
--     upto_seq
--     rows       … 入った行の数
--     rows_hash  … 入った行を決まった形に並べた SHA-256（worker/src/ledgerSeal.js の rowsHash）
--     prev_hash  … 前の封の hash（最初は ''）
--     hash       … SHA-256(prev_hash, n, upto_seq, rows_hash)。1行でも書き換えると、それ以降の封が合わなくなる
--   ledger_cursor … 定期処理がどこまで読んだか（全店で1行・change_log の seq）
-- 封は追記だけ（書き換え・削除はトリガーで止める。店の削除＝deletion_pending_at の店だけ消せる）。
-- 店の端末は最新の封を覚えて、次に開いたときにつながりを確かめる（app/src/composables/useLedgerCheck.js）。
-- ロールバック: 新しい表だけ。旧 Worker は読まない（封が増えなくなるだけ）。
CREATE TABLE IF NOT EXISTS ledger_seals (
  shop_code  TEXT NOT NULL,
  n          INTEGER NOT NULL,
  from_seq   INTEGER NOT NULL,
  upto_seq   INTEGER NOT NULL,
  rows       INTEGER NOT NULL,
  rows_hash  TEXT NOT NULL,
  prev_hash  TEXT NOT NULL,
  hash       TEXT NOT NULL,
  at         TEXT NOT NULL,
  PRIMARY KEY (shop_code, n)
);
CREATE TABLE IF NOT EXISTS ledger_cursor (
  id       INTEGER PRIMARY KEY CHECK (id = 1),
  through  INTEGER NOT NULL
);

CREATE TRIGGER IF NOT EXISTS trg_ledger_seals_no_update
BEFORE UPDATE ON ledger_seals
BEGIN
  SELECT RAISE(ABORT, 'ledger_seals is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_ledger_seals_no_delete
BEFORE DELETE ON ledger_seals
WHEN NOT EXISTS (SELECT 1 FROM stores WHERE shop_code = OLD.shop_code AND deletion_pending_at IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'ledger_seals is append-only');
END;

-- このマイグレーションの印（scripts/migrate.sh・最後に作る）
CREATE INDEX IF NOT EXISTS idx_ledger_seals_upto ON ledger_seals (shop_code, upto_seq);
