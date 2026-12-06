# 2026-12-06 — 古い文書・記録を消す

- version: 0.272.12 → **0.272.13**

User: 不要なモック・古い文書を徹底的に消したい（テストとリファクタリングは他のセッションが担当）。

- モック: `docs/mocks/`・`prototypes/` は 0.272.3 で削除済み。アプリ側に使われていないモック・デモは無し（`CoachDemo.vue` は発注で使用中）
- 消した文書（約 170 files。git の履歴で読める）:
  - `docs/export/`（vault・zip）、`docs/quality-foundation/archive/`（月別 session log・proposals）、`session-log.md`
  - dated audit・snapshot: `audit-2026-07.md`、`holistic-review-2026-07.md`、`quality-foundation/audit-2026-07-25.md`、
    `quality-foundation/project-status.md`、`sprint-plan-2026-07-27.md`、`documentation-inventory.md`
  - 役目を終えたもの: `test-checklist-new-features.md`、`intake-reviews.md`（D-030で休止）、`room-url-design.md`（実装済み・現行は sync-spec）、
    `cc-session-plan.md`、`privacy-retention-draft.md`（privacy-policy へ反映済み）
  - 完了タスクの詳細: `completed-2026-07`・CI-001・DEP-001・DOC-001・DOC-002・DATA-001・IMPORT-001・UI-004・UI-006
  - 2026-11 の session 記録 111 件
- 残したもの: `bug-reports.md`（e2e のコメントが R-001/F-001 を参照）、DATA-002（AGENTS.md が未解消として参照）、
  最近完了した CAP/REC/OBS/CLOCK/AUDIT/SYNC/SEC-006（現行機能の設計・検証が載っている）、Play 系（A1 で使う）、proposals.md（承認待ちあり）
- リンク: 消した先への Markdown リンクは文字だけにした。索引（`docs/README.md`・QF README・sessions/README・AGENTS.md）の履歴の説明を
  「消した。git の履歴で読める」に直した。整理ルールを「役目を終えた文書は残さず消す」に変えた（User 依頼）
- コード: `check-docs-links.mjs` の `docs/export` 除外を外した。`masterImportWarning.js` のコメントと privacy の根拠の書き添えから消したファイル名を直した
- 検証: `node scripts/check-docs-links.mjs` OK、`cd app && npm run build` OK
- 残件: `proposals.md`（162K）の採用・却下済みの節を消すか、`decisions.md`（88K）の廃止済み判断を短くするかは User 判断
