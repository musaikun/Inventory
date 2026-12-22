# 2026-12-22 — REF-001 App 48回目: 残りの画面を TS へ（2回目）

- version: 0.295.76 → **0.295.77**
- task: REF-001

User: 「他のセッションも動いていません。あなたが残りをすべてやってください」の続き
- TS にした（1ファイル1 commit）: `HistoryCalendarPage`・`TaskDetailPage`・`DuplicateItemsSheet`・`DoneHistory`・`ChecklistTemplatesPage`・`StaffJoinPage`
- 先に足したテスト（TS にする前の形で通るのを確かめた）: `DuplicateItemsSheet.merge.test.js`（まとめる・単位が違えば止める・別の品目）
- 変わるのは壊れた値のときだけ: セッションの一覧・取り寄せた業務・招待の答えは記録の形のものだけ持つ。文面の無い失敗は 401 と見なさない
- 検証: `test:gate`（2,027）・`test:ui`（1,466）・app と worker の typecheck・build・check-structure・check-rules・check-docs-links・E2E（72 通過）
- 次: TS でない製品コードは 16件（画面 15、shared 1）
