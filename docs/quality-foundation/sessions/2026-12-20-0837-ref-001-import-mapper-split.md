# 2026-12-20 REF-001 取込 7回目: 品目リストの列指定を分ける・レシピの用途の不具合

- 依頼: User「取込の画面を引き受けて進めて」（続き）
- 6回目（a0fdcda）の develop-preview: 関門・E2E・配信まで通った
- 先にテストを足した（移す前のコードで通るのを確かめた）: `ImportMapper.more.test` 26 件と `ImportMapper.pdf.test` に元のPDFを見ている間の Esc。変異 61 のうち 52（もとの3ファイルでは 8）。残る9つは同値
- 不具合を直した（d43b3a9）: 品目リストの列指定（ImportMapper）が、レシピの用途（for）を見ずに当てていた。同じ形の表だと、納品書のために保存した読み方で品目リストを読み、「レシピで読みました」と出る。421f14c で用途を持たせたときから。RowMapperModal・useDataImport と同じく、用途が品目リスト（用途の無い古いものを含む）だけを当てる
- 分けた（10a0a2e）: `ImportMapper.vue` 639 → 358。中身は `composables/useImportMapper.ts`（362・strict の TS）。画面には見せ方と元のPDFの重ね・Esc だけ
- 画面の `lang="ts"` は保留（手元の stash）: 出す `matchedRecipe` は当たらないと null だが、`useSettingsImport.ts`（共有・App 側）の型と `ItemImportPreviewModal` の props に null が無い。次に ItemImportPreviewModal を TS にしてから、`useSettingsImport.ts` の `matchedRecipe?` に `| null` を足す（型だけ。App 側へ知らせる）
- `test:ui` で `InventoryTable.cells.test` の「手で足した品目は編集・削除できる」が回によって落ちる（取込と関係なし・App 側のファイル。単独で回すと通る回がある）
- 検証: app `npm run typecheck`・`npm run test:gate`（1,987）・`npm run test:ui`（1,265 のうち上の1件）・`npm run build`・eslint・`node scripts/check-structure.mjs`・`node scripts/check-rules.mjs`・`node scripts/check-docs-links.mjs`
- version: 0.295.32
- 次: ItemImportPreviewModal（739 → 分けて TS）→ ImportMapper の lang=ts → AxisAssignFocus（1,915）
