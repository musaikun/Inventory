# 2026-12-21 — REF-001 App 46回目: 残りの composables を TS へ（2回目）

- version: 0.295.74 → **0.295.75**
- task: REF-001

User: 「他のセッションも動いていません。あなたが残りをすべてやってください」の続き
- TS にした（1ファイル1 commit）: `useTasks`・`useSession`、画面 `TaskNews`。composables の JS はこれで無くなった
- useTasks: 1件の形（`Task`・`TaskNote`）と、端末・サーバーから来たものの確かめ・権限の規則へ渡す形（`taskLike`）は新しい `taskShape.ts` へ（500行に収める）。
  権限の判定（canToggleTask など）は `unknown` を受けて同じ規則で見る
- useSession: 型と確かめは新しい `sessionShape.ts` へ。端末に残っていた進行中セッションと begin/resume に渡るものは、id が文字のときだけ使う（壊れた値は持たない）。
  完了要求・失敗の読み分けの流れは変えない
- 検証: `test:gate`（2,027）・`test:ui`（1,461）・app と worker の typecheck・build・check-structure・check-rules・check-docs-links・E2E（72 通過）
- 次: TS でない製品コードは 27件（画面 26、shared 1）
