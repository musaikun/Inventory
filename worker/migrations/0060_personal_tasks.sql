-- 店舗共有の tasks・change_log・集計から分離。本人の認証IDを必ずキーに含める。
CREATE TABLE IF NOT EXISTS personal_tasks (
  shop_code TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  id TEXT NOT NULL,
  body TEXT NOT NULL,
  start_day TEXT NOT NULL,
  frequency TEXT NOT NULL,
  completed_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY(shop_code,actor_id,id)
);
