# 2026-12-20 REF-001 取込 10回目: AxisAssignFocus を分ける

- 依頼: User「つづき」
- 9回目（302a0c86）の develop-preview: 関門・E2E・配信まで通った
- 先にテストの抜けを埋めた（2e9e6104・`AxisAssignFocus.more.test` 36 件。変異 79 のうち 36 → 75。残る4つは同値）
- `useLongPressPick`・`services/countOrder` を TS に（a930b76a・286dd415）
- 処理を composable 6つへ（59644b7d）、画面を部品7つへ（62930bce）。`AxisAssignFocus.vue` 1,915 → 982（structure-baseline も 982 へ）
- 不具合: 分類先ホイールの円筒が奥へ下がっていなかった（RADIUS 未定義で `translateZ(NaNpx)`。7dc9b56 から）。6e5800a7 で直し、テストで押さえた
- 目で確かめた: 分ける前と後を Chromium で12の状態ずつ撮り、名前の変更の入力の focus のほかは同じ
- 残件: 親を `lang="ts"` にする。500 行へ（ホイールの部品・軸の選び方の composable）。`InventoryTable.cells` の1件が `test:ui` の全体の回で時々落ちる（App 側の担当。単独では通る）
- 検証: app `npm run typecheck`・`npm run test:gate`（1,990）・`npm run test:ui`（1,392 のうち上の1件）・`npm run build`・`node scripts/check-structure.mjs`・`node scripts/check-rules.mjs`・`node scripts/check-docs-links.mjs`
- version: 0.295.37
