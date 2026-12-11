# 2026-12-11 02:28 — HEALTH-001 Phase 2: 関門の定義の変更の事後検知・E2E の後片付け

- **依頼**: User「OKいったんphaseをすべて終わらせます　続きに行きましょう」→ Phase 2 を進める
- **変更**
  - `scripts/health/gate-files.mjs`: 関門の定義のファイル（workflow・scripts・quality・E2E の起動と core・各 package.json の `scripts`・設定）を1か所で決める
  - `scripts/health/gate-watch.mjs` と `.github/workflows/gate-watch.yml`: develop への push と8時間ごとに、関門の定義を変えた commit を label `gate-change` の issue へ書く（`--trial` で試験の印）
  - `collect-github.mjs` の `gateWatchEvidence`: CICD-01 の detector（最後に成功した gate-watch）・events（24時間以内に書かれたか）・trial を集める
  - `e2e/scripts/clean-state.sh`: E2E の状態フォルダ以外を消さない守り。`start-worker.sh` はこれを通す。DX-01.push が素の `rm -rf` を探し、テストを回す
  - `quality-measure.yml`: schedule が来ない日に備え、Develop Pages Preview の成功の後にも動く（その日すでに成功していれば飛ばす）
  - 古い候補だった pro-review-runbook・web-release-readiness は、権限の置き場所と SHA 固定だけの変更で本文に影響なし → `reviewed` を更新
- **検証**: `node --test scripts/health/*.test.mjs e2e/scripts/*.test.mjs` 31 pass、check-docs-links・status --check・check-structure・check-rubric・check-skips OK、`app` build OK
- **version**: 0.284.55
- **残件**: G-SEC-2・G-DATA-1 を production-backend の preflight へ／SEC-01・09・10 の収集／actionlint（CICD-06）／User の GitHub 設定（ruleset・secret scanning・push protection・Dependabot alerts・CodeQL）
