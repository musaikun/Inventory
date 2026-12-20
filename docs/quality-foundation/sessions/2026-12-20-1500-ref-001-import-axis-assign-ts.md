# 2026-12-20 REF-001 取込 11回目: AxisAssignFocus を 500 行の下へ・TS へ

- 依頼: User「つづき」
- 10回目（aee13dd1）の develop の CI: 関門・E2E・配信まで通った
- `useRowHideSwipe` を TS に（ce4dfdb0。使うのはこの画面だけ）
- `AxisAssignFocus.vue` 982 → 403（1341de6e）。composable 4つ（`useAxisChoice`・`useAxisProgress`・`useGhostClick`・`useAxisRowActions`）と部品 4つ（`AxisAssignHead`・`AxisAssignProgress`・`AxisGroupWheel`・`AxisItemPool`）へ移した。大きなファイルの記録から外れた
- `CountOrderSheet`（93cf1fcf）と `AxisAssignFocus`（c5b3cd84）を `lang="ts"` に。取込の画面が持つ JS・大きなファイルは無くなった（担当の分は終わり）
- 目で確かめた: 分ける前と後を Chromium で 18 の状態（並び替え 12・導線 6）ずつ撮り、画素まで同じ
- 検証: app `npm run typecheck`・`npm run test:gate`（1,995）・`npm run build`・eslint・`node scripts/check-structure.mjs`・`node scripts/check-rules.mjs`・`node scripts/check-docs-links.mjs`。AxisAssignFocus のテスト 163 件
- 残件: なし（取込の画面）。`InventoryTable.cells` の1件が `test:ui` の全体の回で時々落ちる件は App 側
- version: 0.295.39
