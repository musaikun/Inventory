-- 0049: 使っていない table を消す（User 2026-12-05）。
--   handoffs        … 申し送り（0032）。機能は 2026-12-05 にやめた。それまでの行も一緒に消える
--   item_par_levels … 適正在庫（0004）。将来用に作ったまま、読み書きするコードが一度も無かった
-- どちらも参照していたのはアカウント削除の DELETE だけで、この版の Worker からは外した。
-- 索引 idx_handoffs_created と 0011 の trigger trg_item_par_levels_active_insert は table と一緒に消える。
--
-- 順番: 本番は migration → Worker deploy を1回で続けて行う（production-backend.yml）。その間の短い窓では
-- 旧 Worker のアカウント削除が「no such table」で失敗する（batch なので何も消えずに失敗し、やり直せば通る）。
-- ロールバック: 旧 Worker へ戻すときは、先に 0004 の item_par_levels と 0032 の handoffs の CREATE を当て直す
-- （空の table があれば旧 Worker のアカウント削除は通る）。消えた行は Time Travel でしか戻らない。
--
-- scripts/migrate.sh は handoffs が残っているときだけこれを当てる（apply_if_present）。
DROP TABLE IF EXISTS handoffs;
DROP TABLE IF EXISTS item_par_levels;
