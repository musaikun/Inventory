# 2026-12-11 04:30 UTC — PERF-01 の予算と pdfjs-dist 6 の時期（User 承認）

- 依頼: User「OK」（PERF-01 の予算 満点 350KB・半分 450KB／pdfjs-dist は受容の期限まで 5 系）
- 変更:
  - `quality/rubric.json` 3.4.0: PERF-01 に full 350・half 450・`threshold_basis`、provisional を外した（点が付くもの 87 → 88）。`rubric-changelog.md` に1行
  - `docs/proposals.md` の pdfjs-dist 据え置きの User 判断を ✅（2027-03-10 まで 5 系。期限の前に利用者の iOS の版を見て決める）
  - health-assessment・HEALTH-001 の項目数と PERF-01 の記述
- 検証: check-rubric・health のテスト 48件・docs-links・status --check（exit 0）
- 残件: axe の19件（画面の作業）／最初に読む JS 411KB を画面ごとに分けて 350KB 以下へ（PERF-01 の満点）／Cloudflare の実測（読み取りの鍵・User）
- version: 0.285.1
