# 2026-12-10 14:18 dompurify の high を解消・Codex の試しの測定と比べる（HEALTH-001）

- 依頼: リポジトリを public に戻したので、公開中の弱点の dompurify の high を直す（User 承認）。Codex が同じ commit を試しに測った結果を共有された
- 変更:
  - App: dompurify 3.4.16 → 3.5.1（posthog-js の範囲 ^3.3.2 の中。`npm update dompurify` で lockfile だけ）。GHSA 5件を解消。`npm audit --omit=dev` の high は受容済みの pdfjs-dist 1件だけ
  - `quality/rubric.json` 3.3.1（文言）: DX-03 の出力のフォルダを名指し（2人の判定が割れたため）。HEALTH-001 に Codex との比較、changelog
- 検証: `cd app && npm run build`・`npm run test:gate`（172 files・1,543 passed）・`npm audit --omit=dev`。基準全体の検査・`check-docs-links.mjs`・`status.mjs --check`・`check-structure.mjs`
- version: 0.284.47
- 残件: Codex の手元で Worker の台帳の障害注入テストが5秒で時間切れ（CI では通る）。Phase 1 の承認待ち
