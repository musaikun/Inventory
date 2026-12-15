# 2026-12-12 — TypeScript 移行の要件レビュー

- version: 0.285.23（計画の基点 `22a27326`、最終取り込み `75cc3a71`）
- task: TS-001

User: 最新の develop を取り込み、移行計画をプロジェクトと要件に照らして精査する。

- develop を fast-forward。既存の DEP-002 のステージ済み変更を復元し、追加レビュー R-1〜R-7 も照合した。
- User の追加依頼に沿い、原本への Codex の追記を独立した提案文書へ移した。500行制限と移行範囲、記録・認可の型境界、改名検査、新旧の互換性、回帰テスト、CI 計測、依存更新の調整を、反映先と状態を持つ7件にまとめた。
- 検証は `node scripts/check-docs-links.mjs`、`git diff --check`、既存のローカル依存での `cd app && npm run build` が成功。`check-rules.mjs` は Windows で Markdown 読み込み時の改行を LF にそろえて実行し成功。実装・型検査の試行は未着手。
- 残件は重要境界のファイルと責務、配信前に要求する互換・回帰確認の確定と User の承認。
