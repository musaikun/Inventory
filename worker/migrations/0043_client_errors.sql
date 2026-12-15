-- エラーの記録（OBS-001・User決定 2026-12-03「エラーも集めたい」）。
-- 端末（画面）とサーバー（Worker）のエラーを、外部のサービスに送らず自前の D1 に集める。
-- 同じエラー（fingerprint）は1日1行にまとめ、回数（count）と最後の時刻（last_at）を進める。
-- 中身: 種類・文面・呼び出しの跡（stack）・画面の場所（path）・アプリの版・ブラウザ（ua）・店（ログインしていれば）。
-- 入力の中身や品目の数は送らない。トークン・メール・長い数字は送る前とサーバーの両方で伏せる。
-- 30日で消す（日次 cron）。店の削除ではその店の行を消す。
CREATE TABLE IF NOT EXISTS client_errors (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  day          TEXT    NOT NULL,              -- YYYY-MM-DD（UTC・まとめる単位）
  fingerprint  TEXT    NOT NULL,
  source       TEXT    NOT NULL,              -- app | worker
  kind         TEXT    NOT NULL,              -- error | rejection | vue | api | worker
  message      TEXT    NOT NULL,
  stack        TEXT,
  path         TEXT,
  app_version  TEXT,
  ua           TEXT,
  shop_code    TEXT,
  count        INTEGER NOT NULL DEFAULT 1,
  first_at     TEXT    NOT NULL,
  last_at      TEXT    NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_client_errors_day_fp ON client_errors (day, fingerprint);
CREATE INDEX IF NOT EXISTS idx_client_errors_last ON client_errors (last_at);
