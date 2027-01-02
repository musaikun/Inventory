-- UX-001: 自分のみの業務に、時刻・メモ・サブタスクを足す（本人だけの表のまま。共有の一覧・変更履歴には出さない）
-- steps_json は [{id,text}]、ticks_json は日ごとに済んだサブタスク {"2027-01-02":["id"]}（1回だけの業務は始まりの日）
ALTER TABLE personal_tasks ADD COLUMN due_time TEXT;
ALTER TABLE personal_tasks ADD COLUMN note TEXT;
ALTER TABLE personal_tasks ADD COLUMN steps_json TEXT;
ALTER TABLE personal_tasks ADD COLUMN ticks_json TEXT;
CREATE INDEX IF NOT EXISTS idx_personal_tasks_time ON personal_tasks(shop_code, actor_id, due_time);
