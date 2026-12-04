# 常時接続でルーム一覧と在席（SYNC-2 段2）

- User: 「進めよう」（SYNC-2 段2）
- 変更:
  - ルーム: `RoomDO` が流すたびに `rooms` を知らせる（3秒に1回まで）。`/sessions` の作成・完了・再開・戻す・破棄も `rooms`（`/lines` は除く）
  - 一覧の画面: つながっている間は `rooms` で読み直し、見回りは60秒に1回。つながらないときは5秒（今まで通り）
  - 在席: 切符に誰かを載せ、`StoreFeedDO` がつないだとき・90秒ごと（alarm）・最後の接続が切れたときに work_sessions を書く。ping が2分半ない接続は閉じる。`hello.presence` の間は端末の `POST /presence` を止める
- 検証: worker vitest 875 passed、e2e `core/store-feed.spec.js` 4 passed、app vitest 2420 passed・build OK・E2E 全体 53 passed、docs検査 OK
- version: 0.261.0
- 残件: 段3（在庫の数・連絡）。本番は Worker の反映（User）
- 詳細: [SYNC-001](../tasks/SYNC-001.md)、仕様 `docs/sync-spec.md`
