# 2026-12-21 — REF-001 App 42回目: 画面（components）に `lang="ts"` を付ける（3回目）

- version: 0.295.70 → **0.295.71**
- task: REF-001

User: 「はい」（誤りの少ない画面から続ける）
- TS にした画面（1ファイル1 commit）: AuthPage・CopyDatesSheet・GuestResultView・OrderExportSheet・ReorderSheet・ReportsPage・SessionHeader・StockQtySheet
- props は型で書いた（ReorderSheet・SessionHeader・StockQtySheet。品目の包みは `Pack`、報告は `BuiltReport` の型をそのまま使う）。
  エラーの文面は `errorText`、登録の結果は `isRecord` で絞る。`as` は使っていない。動きは変えていない
  （`split('-')` の分解に既定の値、`?.qty < 0` を `(?.qty ?? 0) < 0` に、`aria-expanded` は 'true'／'false' の文字で同じ値）
- 検証: `test:gate`（2,027）・`test:ui`（1,455）・app と worker の typecheck・build・check-structure・check-rules・check-docs-links・E2E（72 通過）
- 次: TS でない製品コードは 47件（画面 40・composables 6・shared 1）。残る画面は型の誤りが10件を超えるもの。
  ConfirmSheet・TaskNews・SessionQtySheet は askConfirm・useTasks が TS になってから
