# 2026-12-21 — REF-001 App 43回目: 画面（components）に `lang="ts"` を付ける（4回目）

- version: 0.295.71 → **0.295.72**
- task: REF-001

User: 「つづける」（型の誤りが多い画面も続ける）
- TS にした画面（1ファイル1 commit）: HiddenItemsList・InlinePick・OrderBaseModal・OrderScheduleModal・OrderSheet・ReorderBulkSheet・SessionReportPanel・TaskMemo
- props は型で書き、既にある型（`OrderAssumptions`・`OrderSchedule`・`OrderRef`）を使う。`as`・`!` は使っていない。動きは変えていない:
  - OrderScheduleModal: 設定の発注の予定は `unknown[]` の型なので、読むときに `normalizeSchedules` を通す（設定には正規化した形で入っているので結果は同じ）
  - HiddenItemsList: 取込で除外した行は `unknown` の行から名前・理由の文字だけを読む（行の並びは変えない。「品目にする」は同じ位置を消す）
  - InlinePick: カレンダーの枠は空きと日の2つの形に分けた。OrderSheet: `null > 0` は `(… ?? 0) > 0` に
- 検証: `test:gate`（2,027）・`test:ui`（1,455）・app と worker の typecheck・build・check-structure・check-rules・check-docs-links・E2E（72 通過）
- 次: TS でない製品コードは 39件（画面 32・composables 6・shared 1）。残る画面は型の誤りが13件以上。
  ConfirmSheet・TaskNews・SessionQtySheet は askConfirm・useTasks が TS になってから
