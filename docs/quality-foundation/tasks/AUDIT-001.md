# AUDIT-001 — 変更の記録（誰が・いつ・何を・前→後）

状態・優先度・担当は `task-list.md` が正。判断は D-054。

## 依頼（User 2026-12-03）

弱い作りの洗い出しへの返事で「変更履歴は確り残す」。

## やったこと

- migration 0042 `change_log`（seq・shop_code・at・actor_id・actor_name・target・target_id・action・changes_json）。
  UPDATE/DELETE はトリガーで止める（店の削除の手続き中だけ消せる）。`scripts/migrate.sh` に登録、店の削除で消す表に追加
- `worker/src/changeLog.js`: `taskChange`・`configChanges`（品目ごと、200品目超はまとめて1行）・`checklistChange`・`logChanges`・`safeLog`・`handleChangeLogGet`
- 書く道: POST /tasks・/tasks/:id/mark・PUT /config・POST /config/patch・POST /checklists・スタッフの操作（承認・断る・停止・再開・削除・役割・できること）
- 読む: `GET /store/:code/changes`。単価の前後は金額を見られる人だけ、スタッフと「管理者だけ」の業務は管理者だけ
- 画面: `ChangeLog.vue`（業務の詳細・進行中のシート・品目の画面の「変更の記録」、履歴の「変更」タブ）、言葉は `services/changeWords.js`

## 検証

- worker `npx vitest run`（changeLog.test.js を含む）
- app `npm run build`・`npx vitest run`（changeWords.test.js・SessionListPage.home.test.js）
- e2e core `tests/core/change-log.spec.js`・`sync-merge.spec.js`

## 残り

- 本番: migration 0042 と Worker の反映（User の production-backend apply）。反映までは記録は書かれない（保存は止まらない）
- 在庫の数・入出庫・棚卸は別の記録（auditLog・movements）にある。1か所で見せるのは後で
- チェック表の✓・業務の経過・申し送りは、それ自体が追記の記録なので入れていない
