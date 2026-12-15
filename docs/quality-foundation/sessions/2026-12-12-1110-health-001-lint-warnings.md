# HEALTH-001: 推奨ルールの警告数（CODE-02）

- 依頼: User「つづけよう」
- 変更:
  - `scripts/health/lintWarnings.mjs`（新）: 関門の lint とは別に、ESLint の推奨（本体の組み込みの規則から。`@eslint/js` は入れない）と vue の recommended を
    警告として app・worker の src で数える（テストは数えない）。vue の見た目だけの規則（layout）は数えない（入れると 9,768件のうち約9,000件がそれ）
  - `quality/lint-baseline.json`（新）: 初回の基準値 751件（app 637・worker 114。多いのは no-unused-vars 387・no-empty 175・vue/attributes-order 146）
  - `collect-repo.mjs` の CODE-02.daily（別の process で数える）・`lintWarnings.test.mjs`
  - 文書: health-assessment §9・HEALTH-001
- 検証（Node 24）: health のテスト 76件・check-rubric・docs-links・status・structure
- version: 0.285.16
- 残件: SUPP-08（upstream-watch の Node の保守終了を関数に分けて読む）、SUPP-09（ライセンスの許可の一覧は User の承認待ち）
