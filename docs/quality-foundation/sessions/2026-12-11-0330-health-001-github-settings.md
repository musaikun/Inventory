# 2026-12-11 03:30 — HEALTH-001 Phase 2: GitHub の安全設定（User の操作）

- **User の操作**（画面の写しで確認）: Settings → Advanced Security で Dependabot alerts・CodeQL（Default setup）・Secret Protection・Push protection を On。
  Settings → Rules → Rulesets で `develop` に Restrict deletions・Block force pushes（Active・bypass なし）
- **確かめたこと**: `rules/branches/develop` が `deletion`・`non_fast_forward`（API）。CodeQL Setup の run が develop で緑。
  安全設定は Actions の token では読めないため、`quality/attestations.json` に人の確認として1件（SEC-10.settings。月1で期限が切れる）
- **わかったこと**: Dependabot が 79件と出た。`npm audit` で数え直すと、配る依存は app の pdfjs-dist（受容済み）1件だけ、Worker 0件。残りは開発の依存（vite・babel・cross-spawn など。CI で動く）
- **触らないもの**: AI Scan・Agentic autofix（AI credits を使う）、Dependabot security updates（更新は関門を通して入れる）
- **version**: 0.284.62
- **残件**: 開発の依存の更新（大きな版上げなし。User の返事待ち）・SEC-09.alerts の鍵
