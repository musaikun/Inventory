# 2026-12-10 10:00 Harness Engineering の A・D: 本番のエラーを読む口と運用の報告

- 依頼: HARN-001 の D（掃除）と A（方式2 = Worker に鍵付きでエラーの要約を返す口）。User 承認
- 変更:
  - Worker: `worker/src/opsErrors.js`（`GET /ops/errors`・`POST /errors` を index.js から移した）。rateLimiter に kind `ops`（15分10回）
  - `scripts/ops-report.mjs`・`.github/workflows/ops-report.yml`（毎日・label `ops-report` の issue 1件）。`production-backend.yml` に鍵を写す step
  - **リポジトリが公開**と途中で分かり、issue・summary にはエラーの件数だけを書く形に変えた（D-057）。lessons に1行
  - 文書: api-design・security-review・ci-cd（8本・「運用の報告」）・non-functional・AGENTS・HARN-001・task-list
- 検証: `cd worker && npm test`（81 files・906 passed、lint 込み）、`test/opsErrors.sqlite.test.js` 3件、`npm run build`、
  `check-docs-links.mjs`（経路65件）、`check-structure.mjs`、`check-api-contract.mjs`、`status.mjs --check`、`node scripts/ops-report.mjs`（本番は口がまだ無く 404 を正しく案内）
- version: 0.284.40
- 残件: User が鍵を GitHub の secret `OPS_READ_KEY` に入れ、Production Backend を apply。その後、本番から読めるか確かめる
