# 2026-12-12 HEALTH-001: 作業記録・Obsidian 同期・外部リンクを測る（HARN-04・KM-06・DOCS-05）

- 依頼: User「つづけよう」（HEALTH-001 の未測定の項目を続ける）
- 変更:
  - `scripts/health/sessions.mjs`（HARN-04）: 直近30日の作業記録に対象 commit・command・結果がそろう割合
  - `scripts/health/obsidian.mjs`（KM-06）: Docs to Obsidian の最後の実行が成功・最後の docs の変更を含む・バケットの `STATUS.md` の sha が一致。
    rubric の「24時間以内」は使わない（docs を変えない日に誤って落ちるため）
  - `.github/workflows/quality-measure.yml`: 採点の前に rclone でバケットの `STATUS.md` を読む
  - `scripts/health/extLinks.mjs`（DOCS-05）: docs の外部 URL を fetch で確かめる。404・410・名前が引けない＝切れ
  - docs: health-assessment・ci-cd・HEALTH-001、ai-usage の reviewed（AGENTS.md の変更に合わせ確認、本文の変更なし）
- 検証（未 commit の作業木、親 f2d3a141）:
  - `node --test scripts/health/*.test.mjs e2e/scripts/*.test.mjs`（app の node_modules を外して）: 90 passed
  - `cd app && npm run build`: OK
  - `node scripts/check-docs-links.mjs`・`node scripts/status.mjs --check`（0）・`node scripts/check-structure.mjs`・
    `node scripts/check-rules.mjs`・`node scripts/health/check-rubric.mjs`: OK
  - 手元の採点: HARN-04 135/179（部分）・DOCS-05 切れ1/75（Pro Review の Worker の `/health`。Worker が今いない）・KM-06 は手元にバケットの鍵が無く unknown（判定は GitHub の実行 f2d3a141 で確認）
- version: 0.285.20
- 残件: OBS-02（重大なエラーの定義を User と決める）。Pro Review の Worker の再デプロイ（pro-review-runbook）
