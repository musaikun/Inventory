# 2026-12-05 — docs/screen-flow.html を削除

- version: 0.272.3 → **0.272.4**

User: 「screen-flow.html も消して」（`2026-12-05-1313-remove-mocks-prototypes.md` の残件の1つ）。

- 消したもの: `docs/screen-flow.html`（v0.119.1 当時の画面遷移図・Mermaid。今の画面とは合っていない）
- リンク: どこからもリンクされていない（名前が出るのは archive と session 記録の文中だけ・履歴なので触らない）
- 検証: `cd app && npm run build` OK。`node scripts/check-docs-links.mjs` は Windows でパスと CRLF を直した写しで回して OK
- 残件（User 判断）: D1 table `handoffs`・`item_par_levels`、`landing/` と `app/public/` の規約ページの二重持ち、
  UI-005（Rive 前提の行）、Worker の `web-push` を devDependencies へ
