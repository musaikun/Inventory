# 2026-12-10 — DOC-006 ⑥: security-review をコードと照合

- version: 0.284.18 → **0.284.19**
- task: DOC-006（進行中）

- 足した境界: 新規登録の停止（D-056）、スタッフの権限（D-031・D-032・`shared/permissions.js`）、トークンの毎日の入れ替えと family 失効（D-058）、
  WS のレート制限と時間一定の比較（CF-001）、店の常時接続の切符、記録の信頼性（D-054・D-055・D-063）、エラーの収集（D-057）、設定の上限 1.5MB/3MB
- 直した gap: OPS-001（observability・構造化 log は実装済み・通知先が未決）、本番は migration 0053 まで（2026-12-08 apply `a3aa5ad0`）、
  登録の bot 対策は登録を開ける前に、依存の自動監視が無いことを足した
- 末尾の古い節（`deploy.sh` を勧める・テスト43件）を現行の短い節へ
- `reviewed: 2026-12-10`。test・remote probe は再実行していない（文書とコードの読み合わせ）
- 検証: `node scripts/check-docs-links.mjs`。前の push（cf501b1f）の CI はすべて成功
- 次: api-design
