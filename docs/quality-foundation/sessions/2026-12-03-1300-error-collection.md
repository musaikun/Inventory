# 2026-12-03 13:00 UTC — エラーを自前の Worker に集める（OBS-001）

- 依頼: User「たのむ」（順番: 時計 → エラー収集 → 完了の部分書き込み → トークン強化 → 容量 → 期間 → 復元 → 記録 → SYNC-2）
- 変更: migration 0043 `client_errors`、`POST /errors`、Worker の未処理例外も記録、端末 `utils/errorReport.js`（main.js で入れる・API の 5xx も）、
  `scripts/errors.sh`、プライバシーポリシー3つの写し・data-safety-audit。D-056
- 検証: worker vitest 全件、app build と vitest 全件、e2e `npm run test:core`、docs検査
- version: 0.252.0
- 残り: 本番の migration 0041〜0043 と Worker の反映（User）。次は「完了の部分書き込み」（DATA-001）
