# 2026-12-11 04:10 UTC — HEALTH-001 Phase 3: 週1の測定（鍵の要らない部分）

- 依頼: User「頼みます」（Phase 3 の鍵の要らない部分から）
- 変更:
  - `.github/workflows/quality-weekly.yml`（新）: 週1（日曜 20:23 UTC）・手動・仕組みを変えた push。カバレッジ・axe・WebKit の smoke・Lighthouse・同期の時間を
    ローカルの Worker とアプリで回し、`scripts/health/weekly.mjs assemble` で証拠にして artifact `weekly-evidence`（14日）へ。`contents: read` だけ
  - 日次の `collect-github.mjs` が最後の成功の run の artifact を読む（週1の5部分だけ受け取る）。PERF-01 は日次で `scripts/health/bundle.mjs`
  - `quality/core-files.json`（QA-03 の芯の20ファイル）・worker に `@vitest/coverage-v8` 4.1.12・e2e に `@axe-core/playwright` 4.14.1・`lighthouse` 13.8.0（版を固定）
  - `e2e/shots/screens.spec.js` に axe（`.shots/axe.json`・落とさない）。`e2e/playwright.webkit.config.js`・`e2e/playwright.perf.config.js`・`e2e/perf/`（新）
  - 文書: ci-cd（workflow 11本）・health-assessment §9・testing・HEALTH-001
- 手元の初回: axe の critical・serious 19件（color-contrast・label-content-name-mismatch・nested-interactive・select-name・scrollable-region-focusable）・
  Lighthouse 82（81・82・83）・同期 p95 26ms・芯の分岐カバレッジ 67.7%（1289/1905）・最初に読む JS 411KB（gzip・1ファイル）。WebKit は手元に無く未実行
- 検証（Node 24）: health のテスト 48件・worker 909件・E2E gate 39+2・docs-links・status --check（exit 0）・structure・check-rubric・actionlint
- version: 0.285.0
- 残件: CI での quality-weekly の初回（WebKit・Lighthouse が Actions で動くか）／PERF-01 の予算（User）／axe の19件を直す（画面の作業）／
  pdfjs-dist 6 の時期（User）／Cloudflare の実測（読み取りの鍵・User）
