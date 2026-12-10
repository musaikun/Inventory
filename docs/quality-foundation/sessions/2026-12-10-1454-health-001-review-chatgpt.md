# 2026-12-10 14:54 品質の測定に ChatGPT の見直しを入れる（HEALTH-001 Phase 1）

- 依頼: ChatGPT の見直し（基準の改ざん・本番の実測・デプロイ前の制御・証拠の鮮度・品質と測定率の分離・履歴の改ざん）を評価し、
  小さな4つ（①〜④）を今入れ、本番の実測を Phase 3 の予定に入れる（User「たのむ」）
- 評価: 鮮度・点と確認率の分離・日次と公開の分離・標準との対応は実装・設計済み。穴は、見張るファイルが `quality/rubric.json` だけで採点と許可の一覧が漏れていたこと
- 変更:
  - 基準 3.3.2（文言）: CICD-01 ② の見張るファイルに `quality/**`・`scripts/health/**`。AGENTS.md に「基準を緩めない（緩めるなら User の承認を commit に）」
  - 日次の報告の先頭に、基準・採点・許可の一覧の直近2日の変更の commit
  - 関門（develop-preview の Worker の job・ci の docs job）に `check-rubric.mjs`・`check-skips.mjs`（QA-09）・採点のテスト。数秒
  - 測定の成否（`collection`: 集めた部分・検査の失敗・証拠なし）を点と別に出す
  - 1回の記録を `runs/<日時>Z-<SHA>.json`（上書きしない）にし、sha256 を issue と HEALTH.md に
  - HEALTH-001 Phase 3 に本番の実測（本番エラー・死活・Cloudflare の実測・SLO。読み取りだけの API トークンは User の承認）
- 検証: `node --test scripts/health/*.test.mjs`（24 pass）・`check-skips.mjs`・`check-rubric.mjs`・`run.mjs --out ../scratch-health`（集めた部分 27/27）・
  `cd app && npm run build`・`check-docs-links.mjs`・`status.mjs --check`・`check-structure.mjs`
- version: 0.284.50
- 残件: Actions での初回の実行（定時 21:41 UTC か User の手動）。R2 の Object Lock と復元の試しは後で
