-- 設定の版番号（SYNC-1b・D-053・User決定 2026-12-03）。
-- 端末は設定を丸ごと送らず「変えたところだけ」を送り、サーバーが今の設定に重ねる。保存のたびに version を1つ進め、
-- 端末が前に受けた版より進んでいれば（その間に他の人が変えた）、重ねた結果を返して端末をそろえる。
--   store_configs.version          … 保存のたびに +1（0＝このマイグレーションより前の行）
--   idx_store_configs_version      … このマイグレーションの印
-- ロールバック: 旧 Worker は列を読まない（丸ごとの保存に戻るだけ）。
ALTER TABLE store_configs ADD COLUMN version INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_store_configs_version ON store_configs (shop_code, version);
