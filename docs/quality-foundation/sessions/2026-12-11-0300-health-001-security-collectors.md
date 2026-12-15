# 2026-12-11 03:00 — HEALTH-001 Phase 2: CodeQL・gitleaks・actionlint・人の確認を測定へ

- **依頼**: User「OKいったんphaseをすべて終わらせます　続きに行きましょう」→ Phase 2 の続き
- **変更**
  - `scripts/health/collect-security.mjs`: SEC-01（CodeQL の開いた critical・high と、その SHA の解析で新しく出たもの。解析が未完了なら差分の証拠は出さない）、
    SEC-09（gitleaks の全履歴を1回・直近48時間の commit を差分に分ける。規則の ID と commit の頭だけ残す）、CICD-06（actionlint。shellcheck 連携は切る）、
    人の確認（`quality/attestations.json` → provenance `attest`。形が違えば error）
  - `quality-measure.yml`: `security-events: read`、gitleaks v8.30.1・actionlint v1.7.12 を `go install`（setup-go v7.1.0 を SHA 固定）
  - `gate-watch.mjs`: 見る範囲を「issue を作った前日より後」に限った（2回目の回で検知器より前の23件を並べてしまった）
  - テスト `scripts/health/security.test.mjs`（5件）。文書: health-assessment §9・ci-cd・HEALTH-001
- **わかったこと**: Actions の token では secret scanning の alert と安全設定（security_and_analysis）は読めない。SEC-09.alerts は欠測、SEC-10 は人の確認で入れる。
  CodeQL・Dependabot alerts は今は無効。gitleaks の全履歴で1件（2026-04 の commit。localStorage のキーの名前で誤検知）
- **検証**: `node --test scripts/health/*.test.mjs e2e/scripts/*.test.mjs` 43 pass。手元で gitleaks・actionlint を同じ版で入れて測定 → CICD-06 pass・SEC-09 fail（上の1件）・SEC-10 unknown。
  actionlint の指摘 0。docs-links・status・structure・rubric・skips OK
- **version**: 0.284.58
- **残件**: gitleaks の誤検知の除外（基準を緩める変更なので User の承認待ち）・secret scanning を読む鍵（User の承認）・User の GitHub 設定・CODE-03
