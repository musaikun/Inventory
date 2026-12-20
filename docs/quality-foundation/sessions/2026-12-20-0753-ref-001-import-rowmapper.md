# 2026-12-20 REF-001 取込 5回目: 過去データの列指定画面を TS へ・当たった読み方で白くなる不具合

- 依頼: User「取込の画面を引き受けて進めて」（続き）
- 4回目（b318839）の develop-preview: 関門・E2E・配信まで通った
- `RowMapperModal.vue` を `lang="ts"` にした（320 行・分けない）
- 先にテスト `RowMapperModal.more.test` 13 件（08ad477）。変異 36 のうち 32 が落ちる。残る4つは同値（壊れた CSV は行が0件・押せないボタンの守り・空の日付は無いのと同じ）と、読み方が当たったときの1行
- 不具合（直した・155e16f）: 保存した読み方が当たると画面が白くなる（`Cannot access 'recipe' before initialization`）。`tryRecipe()` を `const recipe` の宣言より前に呼んでいた（86c757c から）。手で日付を入れた読み方は日付の列を持たないので `useDataImport` では使われず、翌月の取込はいつも列指定へ来て、そこで当たって止まる。`RowMapperModal.recipe.test` 4 件（直す前は3件が落ちる）。`docs/lessons.md` に1行
- 検証: app `npm run typecheck`・`npm run test:gate`（1,987）・`npm run build`・eslint・`node scripts/check-structure.mjs`（TS でない製品コード 264）・`node scripts/check-rules.mjs`・`node scripts/check-docs-links.mjs`
- version: 0.295.28
- 次: DeliveryImportModal（292）・PastStocktakeImportModal（447）・ImportBuildPreview（226）・ImportMapper（639）・ItemImportPreviewModal（739）。そのあと AxisAssignFocus（1,915）
