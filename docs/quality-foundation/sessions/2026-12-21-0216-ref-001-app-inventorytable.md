# 2026-12-21 — REF-001 App 32回目: InventoryTable を分ける

- version: 0.295.44 → **0.295.45**
- task: REF-001

User: 「InventoryTable を分けよう」
- テスト: 足していない。見出し行と進み具合の行をわざと壊すと、今のテスト（InventoryTable の14本ほか画面のテスト）で 16 中 16 が落ちた
- 消した（別の commit）: 使っていない `.order-qty` の CSS（scoped で、この部品のテンプレートに無い）
- 分割: `InventoryTable.vue` 575 → 471（大きなファイルの記録から外れた）。表の見出し行 `TableHead.vue`・「N / M 件入力済み」の行 `TableProgress.vue`
  （progress のスロットは親からそのまま差し替えられる）。CSS はセレクタの強さを元と同じにした（`.th-*` より `th` の余白と寄せが勝つまま）。
  最大化中の固定見出しと preview の数量列は `:deep` で親に残す。どちらも `lang="ts"`
- 画面: 一時的な vite の画面で旧と新を11場面（基本・写真・枠いっぱい・発注・preview・見出しなし・スロットの差し替え・全部閉じる・最大化・見出しの hover・スクロール中の固定）撮り、画素まで同じ
- 検証: `test:gate`（2,006）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・E2E（72 通過）。
  `test:ui` は 1,413 中 1 件落ちる（`swipeSurfaces.test.js` の `AxisAssignFocus.vue` の `.af-list`。取込のセッションの 1341de6e から。担当外）。
  `InventoryTable.cells` の1件が回によって落ちることがある（前からある。続けて3回は通った）
- 次: 分割の残りは HistoryCalendar・useSession・StaffPage・JournalPage・useTasks・SessionListPage
