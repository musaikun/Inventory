# 常時接続で在庫の数・発注・申し送り（SYNC-2 段3）

- User: 「それでたのむ」（SYNC-2 段3）
- 変更:
  - Worker `feedKindsFor`: `stock`（入出庫・`/history`・`/imports`・回の完了と再開）、`orders`（発注）、`handoffs`（申し送り）
  - 端末: `handoffs` は `pullHandoffs`。App.vue が `stock` で履歴＋入出庫、`orders` で発注を読み直す。つながったときは聞いている全部を読み直す
- 検証: worker vitest 875 passed、e2e `core/store-feed.spec.js` 5 passed、app vitest 2420 passed・build OK・E2E 全体 54 passed、docs検査 OK
- version: 0.262.0
- 残件: SYNC-001 完了。本番は migration 0041 → Worker の反映（User）。常時接続（DO）は Worker の反映で作られる
- 詳細: [SYNC-001](../tasks/SYNC-001.md)、仕様 `docs/sync-spec.md`
