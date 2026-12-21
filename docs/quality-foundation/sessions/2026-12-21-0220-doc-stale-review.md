# 2026-12-21 古い文書の照合（16件 → 0件）

- 依頼: User「古い文書の照合を進めて」
- 前の push（e8a5baf9・0.295.43）の develop の CI: 関門・品質の測定・配信まで通った（Actions の新しい版で artifact の受け渡しも動いた）
- 中身を直したもの:
  - `d1-recovery-runbook.md`: 削除の再適用の表の一覧が 12 表以上足りなかった（スタッフ・やること・AI 用の鍵など）。`accountDeletion.ts` の `deletionStatements()` を正として指し、写しを持たない形にした
  - `web-release-readiness.md`: 本番の D1 は 2026-12-15 以降の apply で 0054 まで（最後は 2026-12-19 の `a0617247`）。`migrate.sh` は 0001〜0054
  - `task-mcp-map.md`: TaskAddSheet の分割で送る処理が `useTaskSubmit.ts` へ移った。呼び出し元と covers を直した
  - `data-model-design.md`: 0054 の表も `shop_code` の索引を持つ（`oauth_clients` は店に結び付かない）。真ん中に残すものに AI 用の鍵と OAuth を足した
  - `health-assessment.md`: 受容は0件（pdfjs-dist の1件を外した）
  - `ai-usage.md`: 自動で回るものに画面のテスト（毎晩）・品質の測定・本番のエラーの報告を足した
- 照合して直す所が無かったもの（`reviewed` だけ今日に）: `ci-cd.md`・`standards/testing.md`・`pro-review-runbook.md`（Actions の版は書いていない）・`mcp-connect-checklist.md`・`standards/code-structure.md`
- 検証: `node scripts/status.mjs`（古い候補なし）・`node scripts/check-docs-links.mjs`・`node scripts/check-rules.mjs`
- 残件: なし
- version: 0.295.44
