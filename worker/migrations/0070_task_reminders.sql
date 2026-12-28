-- UX-001: 業務のリマインド。頼んだ本人の端末にだけ、選んだ日時に通知する。1つの業務に本人1件。送ったら行を消す（at は UTC の ISO）
CREATE TABLE IF NOT EXISTS task_reminders (
  shop_code TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY(shop_code,actor_id,task_id)
);
CREATE INDEX IF NOT EXISTS idx_task_reminders_at ON task_reminders(at);
