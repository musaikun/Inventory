# 2026-12-21 — REF-001 App 47回目: 残りの画面を TS へ（1回目）

- version: 0.295.75 → **0.295.76**
- task: REF-001

User: 「他のセッションも動いていません。あなたが残りをすべてやってください」の続き
- TS にした（1ファイル1 commit）: `ChangeLog`・`ChecklistsPage`・`RoutineRecords`・`HideManagePage`・`SessionQtySheet`
- 先に足したテスト（TS にする前の形で通るのを確かめた）: `ChecklistsPage.history.test.js`（記録の1行と開く回）・
  `RoutineRecords.day.test.js`（日を押した中身と開く回）・`SessionQtySheet.test.js` に入力済みの数と操作ログ（確定は中身1つで返す形に直した）
- SessionQtySheet: 確認の状態に無い項目（isEdit・price・tagA・tagB）を渡していたのを別の commit で外した（いつも空で、ConfirmModal の既定と同じ）。
  在庫・操作ログ・補充目標は形を確かめて渡す（変わるのは壊れた値のときだけ）
- changeUndo: 品目の設定を型のまま受ける（`object` で受けて中で絞る）
- 検証: `test:gate`（2,027）・`test:ui`（1,464。1件 `AxisAssignFocus.more` が E2E と並走中に落ち、単独で2回通過）・app と worker の typecheck・build・check-structure・check-rules・check-docs-links・E2E（72 通過）
- 次: TS でない製品コードは 22件（画面 21、shared 1）
