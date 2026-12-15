# 2026-12-03 11:00 UTC — 変更の記録（AUDIT-001）

- 依頼: 弱い作りの洗い出しへの User の返事「変更履歴は確り残す」（ほかに 時計・エラー収集・完了の部分書き込み・トークン強化 も順に）
- 変更: migration 0042 `change_log`（追記だけ・トリガー）、`worker/src/changeLog.js`、業務・設定・チェック表・スタッフの保存の道で記録、
  `GET /store/:code/changes`、画面 `ChangeLog.vue`（業務の詳細・進行中のシート・品目の画面・履歴の「変更」タブ）。D-054
- 検証: worker vitest 全件、app build と vitest 全件、e2e `npm run test:core`（16 passed）、docs検査 OK。UI の E2E 全体は develop-preview に任せた
- version: 0.250.0
- 残り: 本番の migration 0041・0042 と Worker の反映（User）。次は「時計」: store_inventory の合流・チェック表・発注をサーバーの時刻に
