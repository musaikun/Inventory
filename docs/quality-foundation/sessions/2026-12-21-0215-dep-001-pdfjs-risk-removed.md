# 2026-12-21 DEP-001 pdfjs-dist の受容を外す

- 依頼: User「外して」（pdfjs-dist 6.5.438 へ上げて、GHSA-hq66-cqwq-w95j の受容が効かなくなった件）
- 前の push（b2f2f3e3・0.295.41）の develop の CI: 関門・品質の測定・配信まで通った
- `quality/accepted-risks.json` の `risks` を空にした（受容を減らす向きの変更。User の承認あり）
- `scripts/health/score.test.mjs` は実物のファイルを受容の見本に使っていたので、外した1件を試験の中の見本へ移した。実物（空）も `checkRubric` に通す
- docs: security-review（対応済みの行）・proposals（User判断）
- 検証: `node --test scripts/health/*.test.mjs`（113）・`node scripts/health/check-rubric.mjs`・`node scripts/check-rules.mjs`・`node scripts/check-docs-links.mjs`
- 残件: なし（実機の iOS 16〜17 の確認と App 側の試験の件は前の記録のまま）
- version: 0.295.42
