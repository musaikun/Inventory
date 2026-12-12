# HEALTH-001 Phase 4: 公開の規約・ポリシーと原文の一致（DOCS-07）

- 依頼: User「つづけよう」
- 変更:
  - `scripts/health/legal.mjs`（新）・`quality/legal-compare.json`（新）: privacy・terms の原文（docs/legal）と公開版（app/public）を、
    start の文から終わりまで、記号・タグ・節番号・空白を外して比べる。`collect-repo.mjs` が DOCS-07.push を出す
  - 原文を公開版に合わせた（7か所。公開版だけ直っていた言い回し: 「下記 §4 の」・外部サービスと localStorage の前置きの文・
    削除ページのリンク・「プライバシーポリシーに従います」・「本ページに掲示」・サポートページのリンク）。事実の食い違いは無かった
  - 文書: health-assessment §9・HEALTH-001・legal の reviewed
- 検証（Node 24）: health のテスト 74件・app の legalPages 47件・docs-links・status・structure・check-rubric。ローカルの採点で DOCS-07 pass
- version: 0.285.13
