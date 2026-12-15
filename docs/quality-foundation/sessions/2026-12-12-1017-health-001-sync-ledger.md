# HEALTH-001 Phase 4: 同期の台帳（DATA-08・DATA-09）

- 依頼: User「つづけよう」
- 変更:
  - `e2e/tests/core/room-converge.spec.js`（新・関門の E2E core）: ゲストが切れても入り直すと切れている間の入力を含む在庫に揃う／
    切れている間の入力は入り直してから届き操作ログに残る／同じ品目の同時入力は全員が版の大きい方に揃い、両方の入力が操作ログに残る
  - `quality/sync-cases.json`（新）: reconnect 3・converge 5 のケース → E2E core のテスト
  - `ledgers.mjs` の `e2eCaseResults`・`syncParts`: 関門の E2E の記録（Playwright の list）を名前で読む。やり直しは最後の行、無い名前は missing。
    `collect-github.mjs` が DATA-08.push・DATA-09.push を出す（実際の関門の記録で、既存の5件が読めることを確かめた）
  - 文書: sync-spec（production証拠の行）・test-cases・health-assessment §9・HEALTH-001
- 検証（Node 24）: E2E test:gate 42＋2・health のテスト 68件・docs-links・status・structure・check-rubric
- version: 0.285.12
