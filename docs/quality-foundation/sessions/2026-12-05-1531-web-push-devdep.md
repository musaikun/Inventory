# 2026-12-05 — Worker の web-push を devDependencies へ

- version: 0.272.5 → **0.272.6**

User: 「web-push も devDependencies へ移して」。

- 理由: Worker は Web Push を WebCrypto で自前に送っている（`worker/src/webPush.js`・2026-10-05）。npm の `web-push` を読むのは
  `webPush.test.js`（参照実装として鍵生成・復号を突き合わせる）と、`wrangler.toml` に書いた VAPID 鍵の作り方だけ
- 変更: `worker/package.json` の `dependencies` を無くし、`web-push` を `devDependencies` へ。本番依存が無くなるので、
  `worker/package-lock.json` は全パッケージに `"dev": true` が付く（今回変わったのは web-push とその依存の17件）
- lockfile は npm で作り直さず、上の2点だけを書き換えた。npm 11 で作り直すと他OS向け esbuild の項目が落ち、Linux の CI で壊れるため
- 検証: `cd worker && npm ci` が通り lockfile は変わらない（package.json と一致）。`npm ls --omit=dev` は空。
  `npx wrangler deploy --dry-run` で bundle できる。`npx vitest run --maxWorkers=4` 74 files / 867 passed
- 残件（User 判断）: D1 table `handoffs`・`item_par_levels`、UI-005（Rive 前提の行）
