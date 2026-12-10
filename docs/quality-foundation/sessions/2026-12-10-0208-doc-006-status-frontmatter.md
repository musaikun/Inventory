# 2026-12-10 — DOC-006: 状況の1枚と文書の先頭プロパティ・鮮度の検査

- version: 0.284.15 → **0.284.16**
- task: DOC-006（進行中）

User: AI が大きな文書を読み直さずに済み、User も現状を追いやすい形に。文書は常に最新に。読みやすさより AI の効率を優先してよい
- 変更:
  - `scripts/status.mjs`（新規）: 完了以外のタスク・直近7件の作業と残件・古い文書の候補・文書の一覧を1枚に。`--out` で Markdown、`--check` で CI の警告
  - `docs/` の現行文書39件の先頭に `summary`・`status`（＋現行は `covers`・`reviewed`）。`reviewed` は各文書の本文にあった最終照合日をそのまま移した
  - CI（`ci.yml` の docs job）に鮮度の警告（止めない・fetch-depth 0）。`Docs to Obsidian` が `STATUS.md` をバケットの直下に置く
  - AGENTS.md の段階1を「`node scripts/status.mjs` → 要る物だけ」に。浅い clone の履歴の取り方、先頭プロパティの決まりを追記
- 見えたこと: 古い候補 35件。sync-spec・security-review・ci-cd・web-release-readiness・test-cases は 2026-10-02 照合のままで、コードは 60日以上先に進んでいる
- 検証: `node scripts/status.mjs`（--check・--out も）、`node scripts/check-docs-links.mjs`、`npx vitest run src/utils/legalPages.test.js`（47）、`cd app && npm run build`
- 残件: ③判断を1件1ファイル ④task-list の整理 ⑤`docs/lessons.md` ⑥古い候補の文書を順に見直す
