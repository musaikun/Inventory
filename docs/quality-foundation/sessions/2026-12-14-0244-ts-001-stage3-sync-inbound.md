# 2026-12-14 02:44 TS-001 段階3（App 側）3: 同期の受け口とルームからのメッセージの型

- 依頼: もう一方のセッションが段階2 を終えたが、メッセージの型はまだ。User「1で」= DO→端末の型も App 側で入れる（端末→DO と RoomDO の送る所は Worker 側に残す）
- 変更: `shared/wsMessage.ts` に `RoomServerMsg`（種類ごとの送る形）・`Received`（受ける形: 種類と項目の名前・値は unknown）・`isRoomServerMsgType`（Record で一覧と型の食い違いを止める）
  → `composables/syncInbound.ts`（`isRoomServerMsg`）→ `useSync` の `onmessage` が通す。shared と app は別の commit
- 検証: わざと入れた一覧の書き忘れ・余計な種類を型の検査が止める。`syncInbound.test`（`_handleMessage` の case がどれも通る）・worker test（1,280）・typecheck（app・worker・shared）・`test:gate`（1,766）・`test:ui`（862）・build・画面の E2E 全部（72）
- version: 0.286.67
- 次: App 側の段階3 は済み。Worker 側の段階3（RoomDO が送る所に RoomServerMsg を当てる・端末→DO の型）は Worker 側のセッション
