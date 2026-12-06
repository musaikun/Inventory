# 2026-12-06 — 芯の unit と build を速くする

- version: 0.274.4
- task: なし（CI の速さの続き。User 「unit・buildも速くできる？」）

- 原因: App の芯の unit（約70秒）のうちテスト本体は約13秒。残りは jsdom の用意（170ファイル・累計151秒）。workflow では Worker の unit → App の unit → build を1つの job で順に回していた
- 変更:
  - jsdom なしで通る App の芯の unit 94ファイルの先頭に `// @vitest-environment node`。ブラウザの有無で分かれるコードを試す `errorReport.test.js`・`resultShare.test.js` は jsdom のまま。既定は jsdom のまま
  - develop-preview: `unit-build` を `worker-unit`・`app-unit`・`app-build` に分けて同時に回す
  - 文書: `docs/standards/testing.md`（書き方に1行）、`docs/ci-cd.md`
- 検証（手元）: `cd app && npm run test:gate` 1523本 約60秒 → 28秒
