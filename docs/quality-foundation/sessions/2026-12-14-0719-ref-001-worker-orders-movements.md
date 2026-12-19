# 2026-12-14 REF-001 Worker 側 回6: 発注・入出庫を分ける／BUG-004・BUG-005

- 依頼: User（REF-001 の Worker 側。storeHandler.js の続き）
- 変更:
  - 12a77416 `_ledgerStmts`（記録帳の文）を `changeLog.ts` へ（型付き）
  - 8db3cfbc 発注を `orderStore.ts` へ（型付き。`_orderWrite` は発注セッションの完了も使う）。`d1Rows.ts` に orders・order_lines
  - 6961177a 入出庫を `movementStore.ts` へ（型付き）。storeHandler.js の使わなくなった import を外した
  - storeHandler.js は 1,624 → 1,199 行。呼ぶ側は変えていない
- BUG-004（見つけて直した）: ac7003c3。発注・入出庫の一覧が明細を ID ごとの `{}` にまとめていたので、ID が `constructor`・`__proto__` などの1件で
  その店の一覧が毎回 500 になっていた。Map で持つ（元 394827b2・406cce7b）
- BUG-005（見つけて直した）: ed825755。入出庫の一覧の byId が、SELECT に created_by_id が無く常に null だった。ほかの端末の入出庫だけ記録した人の ID が欠け、
  品目の履歴の人数が少なく出ていた。SELECT に足した（元 ca45fc50）。応答の形は変わらない
- 検証: 足したテストは直す前のコードで落ちる。worker typecheck 0・worker test 1,307・app typecheck 0・test:gate・build・E2E gate・画面の E2E 全部・
  check-structure・check-rules・check-docs-links・check-api-contract
- 本番: Worker の変更なので、User が Production Backend のボタンを押したときに出る
- version: 0.286.81
- 次: storeHandler.js の残り（設定・在庫・履歴・snapshot の canonical 化・完了）。完了は 500 行を超えるので役目で2つに分ける
