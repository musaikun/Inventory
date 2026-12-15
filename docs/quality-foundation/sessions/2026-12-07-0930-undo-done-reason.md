# 2026-12-07 — 済んだ業務を履歴から取り消す（理由は任意）

- version: 0.280.0（minor）
- User 依頼: 済んだ業務はホームに出さず履歴で見せる。取り消しは打ち消しの記録を足し、元は消さない（完全性・真正性・追跡可能性など）。理由は任意（User 回答 2026-12-07）

## 変更

- `useTasks.js` `canUndoDone`・`undoDone(id, reason)`: 取り消せる人は ○ の取り消しと同じ。「全員」・申請・取り寄せただけの記録は除く。理由は送信にだけ載せ、業務の行には持たない
- `DoneHistory.vue`: 各行に「取り消す」（進行中は除く）。理由の欄は空でもよい
- Worker `index.js`・`changeLog.js` `withUndoReason`: 取り消しの記録（change_log の `undo`）に `reason` を足す。済み（`done`）の記録はそのまま残る
- e2e core `change-log.spec.js`: done→undo の順で残り、理由が付くこと
- docs: spec F-09、api-design（tasks POST の `undoReason`）、decisions

## 検証

- app: eslint OK・vitest 2366 passed・build OK
- worker: eslint OK（ESLint 10 のため `npm ci` し直した）・vitest 878 passed
- e2e: 全件 65 passed（core change-log の新しい1件を含む）
- 画面: 一時の spec で 追加→○→履歴の済んだ→取り消す（理由入力）→行が消える を確かめた

## 残件・注意

- 理由が記録に残るのは本番 Worker を apply してから（手動ボタン・User）。それまでも取り消し自体は今の経路で動き、理由だけ残らない
- 「品目情報がない」は保留
