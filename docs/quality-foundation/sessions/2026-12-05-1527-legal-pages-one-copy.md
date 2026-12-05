# 2026-12-05 — 規約ページを app/public の1か所に

- version: 0.272.4 → **0.272.5**

User: 「規約ページの二重持ちも片方にまとめて」。

- 残した方: `app/public/privacy.html`・`terms.html`・`support.html`。アプリと一緒に配られ、アプリ内のリンク（設定・ランディング・
  アカウント削除・スタッフ参加）と Play の審査用 URL（`play-reviewer-guide.md`）が指しているのはこちら
- 消した方: `landing/privacy.html`・`terms.html`・`support.html`（中身は同じで、戻り先のリンクとアカウント削除への案内だけ違うコピー）。
  `landing/` を配る workflow・script は無い
- `landing/index.html` のフッターは `./privacy.html` などのまま。アプリと同じ場所で配れば届く。別の場所に置くときは
  アプリの公開URL（DS-08 で未定）へ向けるよう、その場所に書き添えた
- 正本の説明を「3か所を揃える」から「`docs/legal/` と `app/public/` の2か所」に直した: `docs/legal/privacy-policy.md`・`terms.md`、
  `app/public/privacy.html`・`terms.html` の頭の注記、`app/src/utils/legalPages.test.js`（landing の3ページを検査対象から外した）
- `tasks/PLAY-004.md`・`RET-001.md` の landing の記述は当時の作業記録なので触っていない
- 検証: `cd app && npx vitest run src/utils/legalPages.test.js src/components/DeleteAccountPage.login.test.js` 2 files / 53 passed。`npm run build` OK。`node scripts/check-docs-links.mjs` は Windows でパスと CRLF を直した写しで回して OK（300 files）
- 残件（User 判断）: D1 table `handoffs`・`item_par_levels`、UI-005（Rive 前提の行）、Worker の `web-push` を devDependencies へ
