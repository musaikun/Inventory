# 2026-12-08 ゲストの受付を止める・生存確認で DO を起こさない

## User の依頼
- 店のセッションがいつもルームなら「受付終了」は要らないのでは → 案B「ゲストの受付を止める」に変える
- ping の無駄を直す

## 変更
- RoomDO: `guests_closed{closed}`（ホストだけ）。storage `guestsClosed`。立っている間はゲストの join を `guests_closed` で断り、入っているゲストを外す。
  `guests_state` を全員へ・`joined.guestsClosed`。新しい session ID の `session_start` で下ろす
- RoomDO: `setWebSocketAutoResponse('{"type":"ping"}' → '{"type":"pong"}')`。`alarm()` は参加中の接続の自動応答の時刻が寿命の内なら延ばす
- App: SyncModal の「受付終了」（解散）→「受付を止める／受付を再開」。止めている間は招待リンク・QR を隠す。ゲストは退室のお知らせ
- develop の 0.282.0（REC-002・SYNC-005）を取り込み、RoomDO の join と alarm を合わせた
- docs: sync-spec・spec・decisions（D-071 に追記）

## 検証
- worker: eslint / npm test（891）
- app: eslint / vitest（2371）/ build
- e2e: 全件 69（新しく `guests-closed.spec.js`）
- docs-links

## 残件
- 本番 Worker の apply（手動ボタン）までは、受付を止める・自動応答は効かない（古い Worker は `guests_closed` を無視する）
