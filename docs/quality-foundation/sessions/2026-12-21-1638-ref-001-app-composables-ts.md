# 2026-12-21 — REF-001 App 45回目: 残りの composables を TS へ（1回目）

- version: 0.295.73 → **0.295.74**
- task: REF-001

User: 「他のセッションも動いていません。あなたが残りをすべてやってください」（composables・取込の画面も含めて App 側が引き取る）
- TS にした（1ファイル1 commit）: `useEscapeKey`・`askConfirm`・`useMovements`・`useHistory`、画面 `ConfirmSheet`
- askConfirm: 確認の状態に型（`ConfirmState`）を付け、答えの受け取りは種類ごとに包む（確認は true のときだけ true・文字は文字か null・お知らせは値なし）。
  文字の欄の鍵盤（`inputmode`）は text・numeric・decimal だけ通す。useTableActions の古い注記を直した
- useMovements・useHistory: 記録は useOrders と同じく `Record<string, unknown>` で持ち、読むところで文字・値を確かめる。
  変わるのは壊れた値のときだけ（端末に残った配列の値でないものは読まない・品目の配列が配列でなければ空・発注の行の品目名は文字だけ）
- 検証: `test:gate`（2,027）・`test:ui`（1,461）・app と worker の typecheck・build・check-structure・check-rules・check-docs-links・E2E（71 通過・1件落ち。落ちたのは画面を通さない記録の封 `core/ledger.spec.js` で、並べて回すと別のテストの毎時の処理が先に封をする揺らぎ。単独で回し直して通過）
- 次: TS でない製品コードは 30件（composables は `useTasks`・`useSession`、画面 26、shared 1）
