# 2026-12-06 — 名前の定義漏れ（ESLint no-undef）を関門に入れる

- version: 0.272.17
- task: TEST-003 の続き（完了のまま）

User: 「no-undef を関門に入れて」

- 変更:
  - `app/eslint.config.mjs`・`worker/eslint.config.mjs`（`no-undef` だけ。worker の lint は `shared/` も見る）。devDependencies に `eslint@9`・`globals`（app には `eslint-plugin-vue` も）を足した
  - `app` の `test:gate` と `worker` の `npm test` の先頭で lint を回す。ci・develop-preview・pro-review・production-backend の関門はこの2つを呼ぶので、workflow は変えていない。lint だけを回すときは `npm run lint`
  - `<script>` が2つある `JournalPage.vue`・`SessionListPage.vue` は、`<script setup>` 側の重複した import（ref・watch）を消した（同じ名前が2回あると lint が読めない）
  - `worker/src/atomicity.test.js`: 発注・入出庫用の偽DBにあった、定義されていない `history` を読む写し残りの分岐を消した
  - 文書: `docs/standards/testing.md`、`docs/ci-cd.md`、`AGENTS.md`、`tasks/TEST-003.md`
- 検証: `isAdmin` の import をわざと消すと `npm run test:gate` が exit 1 で止まる。戻すと `cd app && npm run test:gate`（1521）、`npm run build`、`cd worker && npm test`（875）が通る
