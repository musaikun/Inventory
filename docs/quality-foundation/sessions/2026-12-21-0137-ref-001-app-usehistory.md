# 2026-12-21 — REF-001 App 31回目: useHistory を分ける

- version: 0.295.39 → **0.295.40**
- task: REF-001

User: 「たのむ」（useHistory を分ける）
- テスト: `composables/useHistory.build.test.js`（10件）。完了時の組み立て（並び・小計の丸め・旗・入数・前月・軸・記録の項目・参加者と操作ログの予備・未入力）・
  過去の取込（名前・空の数・単価の別名・名前の無い行）・CSV（見出し・ジャンルの順・式の頭・合計・CRLF）・リモートの版（同じ版・端末だけが版を持つ）。
  既存のテストと合わせ、わざと壊すと 39 中 38 で落ちる（もとは 10。残る1つは同じ値を付け直すだけ）
- 分割: `useHistory.js` 579 → 369（大きなファイルの記録から外れた）。どれも純粋な関数で TS:
  組み立てと取込の行 `services/snapshotBuild.ts`・CSV `services/snapshotCsv.ts`（画面から `Record<string, unknown>` で来るので形を確かめて読む）・
  リモートの版で置き換えてよいか `services/snapshotMerge.ts`。useHistory は端末への保管と版だけを持つ。移した先でも要所を壊すと 11 中 11 で落ちる
- 型: useHistory.js 本体の TS 化はまだ（保管の reactive の型が要る。composable の TS 化でまとめて）
- 検証: `test:gate`（2,005）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・E2E（72 通過）。
  `test:ui` は 1,412 中 1 件落ちる（`swipeSurfaces.test.js` の `AxisAssignFocus.vue` の `.af-list`）。取込のセッションの 1341de6e で CSS を子へ移したためで、この変更とは関係なし（担当外なので触らない）
- 次: 分割の残りは InventoryTable・HistoryCalendar・useSession・StaffPage・JournalPage・useTasks・SessionListPage
