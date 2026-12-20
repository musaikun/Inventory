# 2026-12-20 REF-001 取込 6回目: 納品・過去棚卸の確認画面とプレビューを TS へ

- 依頼: User「取込の画面を引き受けて進めて」（続き）
- 5回目（1bb7315・列指定画面の不具合の修正を含む）の develop-preview: 関門・E2E・配信まで通った
- `lang="ts"` にした（どれも 500 行以下で分けない）: `DeliveryImportModal.vue`・`PastStocktakeImportModal.vue`・`ImportBuildPreview.vue`
- 先にテストを足した（移す前のコードで通るのを確かめた）
  - `DeliveryImportModal.more.test` 12 件。変異 44 のうち 41
  - `PastStocktakeImportModal.more.test` 21 件。変異 54 のうち 45（もとの 36 件では 21）
  - `ImportBuildPreview.test` 19 件（テストが無かった。偽の時計で組み上がりの順番と閉じる時刻を見る）。変異 40 のうち 36
  - 残る変異は同値（取消のあとは saved・failed が空・隠れた／押せないボタンの守り・名前は読む時に整えてある・五十音は名前の並べ替えと同じ など）
- 型で変わったこと: 納品取込の✓の切り替えを関数にした（input のときだけ読む）。過去棚卸の取り消した結果は ok を持たないので、`mergeCommitResults` の前回は importBatchId・saved・failed だけを要る形にした。中身は変えていない
- 呼ぶ側の `DataPort.vue`・`ImportMapper.vue` は JS のまま
- 検証: app `npm run typecheck`・`npm run test:gate`（1,987）・`npm run test:ui`（1,219）・`npm run build`・eslint・`node scripts/check-structure.mjs`・`node scripts/check-rules.mjs`・`node scripts/check-docs-links.mjs`
- version: 0.295.30
- 次: ImportMapper（639 → 分ける）・ItemImportPreviewModal（739 → 分ける）。そのあと AxisAssignFocus（1,915）
