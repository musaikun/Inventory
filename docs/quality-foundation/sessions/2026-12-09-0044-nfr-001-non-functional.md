# 2026-12-09 — 非機能要件の文書を作る

- version: 0.284.12 → **0.284.13**
- task: NFR-001

User: 「非機能要件の文書を作って」
- 変更: `docs/non-functional.md` を新規（信頼性・可用性・バックアップ・性能・セキュリティ・保持・監視・互換・アクセシビリティ・保守性）。
  現状は `constants.js`・`wrangler.toml`・`_headers`・workflow・decisions から書いた事実。目標の数値は案
- 索引: `docs/README.md` の現行仕様の表、AGENTS.md の段階2の表、task-list に NFR-001
- 気付いたこと: `data-model-design.md` の容量計算は D1 1つ 10GB（Paid の値）だが、運用は Free plan（D-020）。要確認として文書に残した。
  standards-gap §3-B「ESLint なし」は古い（app・worker に eslint.config.mjs がある）
- 検証: `node scripts/check-docs-links.mjs`
- 残件（User）: 文書末尾「User 判断待ち」の6点
