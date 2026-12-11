# 2026-12-11 02:45 — HEALTH-001 Phase 2: G-SEC-2・G-DATA-1 を本番 Worker の反映前へ

- **依頼**: User「OKいったんphaseをすべて終わらせます　続きに行きましょう」→ Phase 2 の続き
- **事故**: 2ddb18fd（0.284.55）で E2E gate が赤。`start-worker.sh` が `cd` の後に `$(dirname "$0")/clean-state.sh` を相対で呼んでいた。
  手元で E2E を回さずに push したのが原因。develop の画面は関門で止まり、出ていない。c1be86dd（0.284.56）で直した（手元で core＋smoke 39件・split 2件 緑）
- **変更**
  - `scripts/health/migrations.mjs` と `quality/migration-ledger.json`: 基準値（本番に当てた53本）より後で DROP・DELETE・RENAME を含む migration に、
    sha256・種類・意図・前提・判断 ID・`worker/test/` の検証テストを要る。基準値は中身ごと固定。DATA-01.ledger として毎日も測る（テストは測定で実際に走らせる）
  - `scripts/health/preflight.mjs`: G-SEC-2（worker）と G-DATA-1 を score.mjs の release の場面で採点し、合格でなければ exit 1。
    `production-backend.yml` の preflight（apply でも通る）に step を足した。出すのは件数と ID だけ
  - `scripts/health/gates.test.mjs`（7件）。文書: health-assessment §9・ci-cd・feature-checklist・HEALTH-001
- **基準**: rubric は変えていない。台帳の基準値は rubric の「既存53本は基準値」どおり（緩める変更ではない）
- **検証**: `node --test scripts/health/*.test.mjs e2e/scripts/*.test.mjs` 38 pass、preflight を手元で実行し合格（Worker の配る依存 0件・後から足した migration 0本）、
  手元の測定（GitHub・audit なし）で DATA-01・G-DATA-1 が pass。docs-links・status・structure・rubric OK、app build OK
- **version**: 0.284.56（修正）・0.284.57
- **残件**: Production Backend の preflight を User が次に押したときに新しい step の結果を確かめる。SEC-01・09・10 の収集、actionlint（CICD-06）、CODE-03、User の GitHub 設定
