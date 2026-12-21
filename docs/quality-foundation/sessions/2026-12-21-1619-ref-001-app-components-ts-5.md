# 2026-12-21 — REF-001 App 44回目: 画面（components）に `lang="ts"` を付ける（5回目）

- version: 0.295.72 → **0.295.73**
- task: REF-001

User: 「はい」（画面の TS を続ける）
- TS にした画面（1ファイル1 commit）: ChecklistRunSheet・ReportPreviewPage・SnapshotAuditLog・PinChangeSheet
- テストを足した: `ChecklistRunSheet.marks.test.js`（印の出し方・付け外し・外せない理由・保存の失敗。TS にする前の版でも通るのを確かめた）、
  `SnapshotAuditLog.view.test.js`（時刻・人・操作・数、フラグに数を出さない）
- 変わるのは壊れた値のときだけ: SnapshotAuditLog は記録の1行を unknown で受け、値でない行を空の行として出す（前は null の行で落ちていた）。
  ChecklistRunSheet は回の記録が無い日の表の項目を、文字の id を持つものだけ読む
- 見送り: DataPort（中の取込の画面が別のセッションの持ち場）・HistoryCalendarPage・ProgressSheet（JS の useHistory・useTasks の型が `never` になる）
- 検証: `test:gate`（2,027）・`test:ui`（1,461）・app と worker の typecheck・build・check-structure・check-rules・check-docs-links・E2E（72 通過）
- 次: TS でない製品コードは 35件（画面 28・composables 6・shared 1）。残る画面の多くは JS の composables に頼るので、
  別のセッションが useTasks・useHistory・useMovements・askConfirm を TS にしたあとの方が早い
