# 2026-12-21 — REF-001 App 40回目: 画面（components）に `lang="ts"` を付ける（1回目）

- version: 0.295.65 → **0.295.66**
- task: REF-001

User: 「たのむ」（components の `lang="ts"`。composables は別のセッションが作業中なので触らない）
- TS にした画面（1ファイル1 commit）: LineIcon・AppMark・PasswordReveal・AppWordmark・SettingsPage・GuestDoneView・RingsBackground・
  SessionFooter・WeatherAsk・LoadingSpinner・KindTag・ItemImageViewer・ItemSearchBar・ModeTabs・TimeGrid・ReopenMovesSheet・
  OrderUndecidedSheet・SessionSearchBar・ChatNotifBanner・CoachDemo・SwipeDemo・HelpTip・NoteField・TaskSteps・StocktakeDoneSheet・
  CsvExportConfirm・ItemHistoryModal・RecordRow・ExitConfirmSheet・VoiceButton・NotifySettings。あわせて `inlinePickState` を TS に
  （改名は LineIcon の commit d3840170 に入ってしまった。型と台帳は f601df2d）
- 型の付け方: props は型で書く（`defineProps<{...}>()`・`withDefaults`）。テンプレートの `$event.target.blur()` は
  `instanceof HTMLElement` で確かめる関数へ。タイマーは `ReturnType<typeof setTimeout>`。`as` は使っていない
- 見送り: askConfirm・useTasks が JS のままだと型が `never` になる画面（ConfirmSheet・TaskNews・SessionQtySheet）、
  外からの記録を多く読む画面（SnapshotAuditLog・ReportPreviewPage・ReorderSheet・ReorderBulkSheet）は次の回
- 検証: `test:gate`（2,024）・`test:ui`（1,452。1回目に1件落ち、再実行で全部通過＝負荷の揺らぎ）・app と worker の typecheck・build・
  check-structure・check-rules・check-docs-links・E2E（72 通過）
- 次: TS でない製品コードは 75件（merge のあと）。残りの画面の続き。composables は別のセッションの作業が済んでから
