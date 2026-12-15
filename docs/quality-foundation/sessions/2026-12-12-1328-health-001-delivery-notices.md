# 2026-12-12 HEALTH-001: 本番に出す道の実測と通知の項目（QA-02・DX-04・CICD-02〜05・KM-02・REQ-04・SEC-15・ARCH-03・OBS-04）

- 依頼: User「ここは引き続き品質の設計を進めていく」（TypeScript・App.vue の分割は別のセッションで要件を詰める。ここではやらない）
- 変更:
  - `scripts/health/delivery.mjs`: 関門（develop-preview）の実行の記録と git の履歴から、不安定率・push から画面まで・commit から画面まで・
    変更失敗率（24時間以内の revert か SHA を書いた直し）・復旧時間・手戻り率。どれも rubric で参考（点にしない）
  - `scripts/health/notices.mjs`: 止まった進行中・User 待ち・security-review の P0/P1 の滞留・大きいファイルの総行数・運用の報告の放置
  - collect-repo・collect-github に配線。docs: health-assessment・HEALTH-001
- 検証（未 commit の作業木、親 cf0aaf28）:
  - `node --test scripts/health/*.test.mjs e2e/scripts/*.test.mjs`（app の node_modules を外して）: 96 passed
  - `node scripts/health/run.mjs --out <scratch>`: 新しい11項目が info で値つき。未実装 34 → 27
  - `cd app && npm run build`・`node scripts/check-docs-links.mjs`・`node scripts/status.mjs --check`（0）・`node scripts/check-structure.mjs`・`node scripts/health/check-rubric.mjs`: OK
- 初回の値: 不安定 0（初回の失敗3はどれも再実行していない＝未判定）・push から画面まで 2.1分・変更失敗率 0.7%（1/141）・
  復旧 0.29時間（8件）・手戻り 19%・User 待ち 10件（最長17日）・security-review の P0 1・P1 8（最長128日）
- 弱いところ: 直しの commit が元の SHA を書くことがほとんど無い（直近60日で1件）ので、変更失敗率は低めに出る
- version: 0.285.21
- 残件: OBS-02（重大なエラーの定義）・AGENT-03 と5軸の評価の手順（四半期の記録の置き場が未定）・SEC-14・UX-09・SDD-04・AGENT-01
