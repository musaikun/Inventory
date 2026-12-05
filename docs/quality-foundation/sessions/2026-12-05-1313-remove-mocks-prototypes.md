# 2026-12-05 — docs/mocks と prototypes を削除

- version: 0.272.2 → **0.272.3**

User: 「docs/mocks と prototypes も消して」（`2026-12-05-0947-cleanup-dead-code-2.md` の残件のうちの2つ）。

- 消したもの: `docs/mocks/`（115 files・約24MB。User と仕様を詰めたときの HTML モックと画面写真）、`prototypes/import-mapping.html`
  （取込の列指定の試作。本体の `ImportMapper.vue` へ移し済み）。アプリ・Worker・CI のどこからも読み込んでいない
- リンク: `docs/proposals.md` の Markdown リンク3件（`mocks/2026-09-30-*.html`）を文字だけにして、削除したことを書いた
- 残したもの: コード・migration・decisions・proposals の「モック docs/mocks/xxx.html」という書き添えは、どの決定の話かを示す出典なので
  そのまま（中身は git の履歴 `45c40cf` 以前で読める）。dated audit の `documentation-inventory.md` も履歴なので触っていない
- 検証: `cd app && npm run build` OK。`node scripts/check-docs-links.mjs` は Windows でパスと CRLF を直した写しで回して OK（リンク切れ0件・298 files）
- 残件（User 判断）: D1 table `handoffs`・`item_par_levels`、`docs/screen-flow.html`、`landing/` と `app/public/` の規約ページの二重持ち、
  UI-005（Rive 前提の行）、Worker の `web-push` を devDependencies へ
