-- 品目の設定を「店に1つの塊」から「品目ごとの行」へ（CAP-001 段2・data-model-design.md §3①）
--   store_config_items … 品目ごとの行。kind = 'n'（品目名が鍵: 単位・単価・振り分け・ID…の各表のその品目の値）
--                         / 'i'（品目の ID が鍵: 品目ごとのまとまり items のその品目）。data_json はその品目の値だけ
--   store_configs.items_split … 1 = 塊（config_json）から品目ごとの表を外し、行が正。0 = 塊が全部を持つ（行は控え）
-- 読み書きは worker/src/configStore.js だけが行う（画面へは今と同じ形に組み立てて返す）。
-- 切り替えは Worker の変数 CONFIG_SPLIT（off / dual / on）。dual は塊を全部残したまま行も書く（戻せる）。
-- 適用は Worker の更新より先。rollback: 表と列は残したまま Worker を戻せる。ただし on で書いた店（items_split = 1）は、
--   先に CONFIG_SPLIT = dual の Worker で塊へ戻す（毎時の定期処理が少しずつ戻す）まで、古い Worker では品目の情報が欠ける。
ALTER TABLE store_configs ADD COLUMN items_split INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS store_config_items (
  shop_code  TEXT NOT NULL,
  kind       TEXT NOT NULL,
  item_key   TEXT NOT NULL,
  data_json  TEXT NOT NULL,
  PRIMARY KEY (shop_code, kind, item_key)
);
-- 消した店・消している最中の店には書かない（store_configs と同じ）
CREATE TRIGGER IF NOT EXISTS trg_store_config_items_active_insert
BEFORE INSERT ON store_config_items
FOR EACH ROW
WHEN NOT EXISTS (
  SELECT 1 FROM stores
  WHERE shop_code = NEW.shop_code
    AND deleted_at IS NULL
    AND deletion_pending_at IS NULL
)
BEGIN
  SELECT RAISE(ABORT, 'account_inactive');
END;
-- 塊へ戻す・行へ移す途中の店を毎時少しずつ探すため（scripts/migrate.sh の適用済みの印・最後に作る）
CREATE INDEX IF NOT EXISTS idx_store_configs_items_split ON store_configs (items_split);
