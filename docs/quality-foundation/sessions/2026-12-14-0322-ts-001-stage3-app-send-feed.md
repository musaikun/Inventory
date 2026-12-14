# 2026-12-14 03:22 TS-001 段階3（App 側）: useSync の送る所と useStoreFeed の受ける所

- 依頼: User「useSync と useStoreFeed の小さい変更を先にやって」（Worker 側の段階3 の確認の後）
- 変更: `useSync` の送る所 24 か所を `sendRoomClientMsg` へ（78e3e65。送る文字列は同じ）。`useSync.send.test` が送る種類と `RoomClientMsg` の種類が同じ集合か・直の send が無いかを見る。
  `composables/feedInbound.ts`（`readFeedMsg`。da55f2e）を `useStoreFeed` の受ける所が通す（9867621）
- 検証: 知らない種類・直の send をわざと入れると `useSync.send.test` が落ちる。lint・typecheck・`test:gate`（1,771）・`test:ui`（862）・build・check-structure・画面の E2E 全部（72）
- version: 0.286.73（もう一方の 0.286.72 と合わせた後）
- 次: 段階4（残る JS と例外の一覧を User が承認して閉じる）
