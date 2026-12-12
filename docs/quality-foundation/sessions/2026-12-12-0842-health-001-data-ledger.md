# 2026-12-12 08:42 UTC — HEALTH-001 Phase 4 C: データの台帳（G-DATA-2）

- 依頼: User「つづけよう」（Phase 4 の C）
- 変更:
  - `scripts/health/ledgers.mjs`（新）: 照合先（tamper・deletion・finalize の12ケース）をコードに持ち、台帳に書いたテストを vitest の JSON で走らせてケースごとに pass・fail。
    書いたテストが見つからないケースは fail（台帳が古い）。DATA-02.run・DATA-03.run（保存先 d1・do・r2 の数）・DATA-10.run を出し、`run.mjs` が `ledgers` を採点へ渡す
  - `quality/data-cases.json`（新）: ケース → テストのファイルと名前
  - `worker/test/ledgerSeal.sqlite.test.js`: 足りなかった封のテスト2件（1行消す・順を入れ替える。どちらもトリガーを外してから）
  - 文書: health-assessment §9・HEALTH-001
- 手元の値: 12ケース全部 pass（DATA-03 3/3）
- 検証（Node 24）: health のテスト 56件・check-rubric・worker 950件・app build・docs-links・status・structure
- version: 0.285.7
- 残件: G-SEC-4 の台帳（authz。read・write・websocket・store_boundary・revocation）、D（点の低下の通知・課題の追跡）
