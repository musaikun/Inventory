# HEALTH-001: 本番の依存のライセンス（SUPP-09）・保守の終わった実行環境（SUPP-08）

- 依頼: User「OK、その許可一覧で進めて、つづけよう」（SUPP-09 の許可の一覧を承認）
- 変更:
  - `quality/license-allow.json`（新・User 承認 2026-12-12）: MIT・ISC・Apache-2.0・BSD-2-Clause・BSD-3-Clause・OFL-1.1・Unlicense・0BSD
  - `scripts/health/licenses.mjs`（新）: app・worker の lockfile の本番の依存（83件）の license を SPDX の式（OR・AND・括弧）で照らす。無いものは不明
  - `scripts/health/eol.mjs`（新）: CI の node-version と extraNodeCycles の保守終了（endoflife.date）と、upstream-watch の deadlines のうち過ぎたもの。
    `upstream-watch.mjs` は Node の版の読み方（`nodeCycles`）をここから使う
  - `collect-repo.mjs` の SUPP-08.weekly（別の process）・SUPP-09.weekly。テスト `licenses.test.mjs`・`eol.test.mjs`
  - 文書: health-assessment §9・HEALTH-001
- 検証（Node 24）: health のテスト 81件（app の依存なしでも）・check-rubric・docs-links・status・structure。
  ローカルの採点で SUPP-08 pass（Node 22・24）・SUPP-09 pass（83件）・CODE-02 0%・SDD-02 67/67。upstream-watch を回して前と同じ出力を確かめた
- version: 0.285.18
- 残件: HARN-02・HARN-04・KM-06・DOCS-05・OBS-02（重大なエラーの分け方が未定）
