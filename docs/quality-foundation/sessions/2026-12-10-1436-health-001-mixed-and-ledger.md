# 2026-12-10 14:36 混ざった証拠の採点と台帳の欠けを固定する（HEALTH-001 Phase 1・Codex の依頼）

- 依頼: Codex の報告（User 経由）。①1つの項目で部分の不合格と欠測が混ざるときの状態・点・上限・確認率を一意にして固定テスト、
  ②G-SEC-4・G-DATA-2 で必須ケースが台帳から抜けたら、残りが緑でも合格にしない（台帳なし／欠けの確認／実行の証拠なし を区別）
- 原因: ①は実装済みだったがテストが無かった。②は文書（gate_rule）にだけあり、採点の関数は台帳を見ていなかった（緑の実行の証拠でも unknown 止まりで、欠けを fail にできなかった）
- 変更:
  - `scripts/health/score.mjs`: 入力 `ledgers`（照合先 expected と台帳の cases）。台帳つきの必須を gate_rule の順で判定。台帳は指紋に入る。unknown の項目に欠けた部分と理由（`missing`）
  - `score.test.mjs`: 3件（B の 違反＋欠測／合格＋欠測 と全順列、CICD-01 の T、台帳の5つの状態と順列）
  - `health-assessment.md`: §3 に部分が混ざるときの決まり、§5 に台帳の照合先と判定の順
- 検証: `node --test scripts/health/*.test.mjs`（23 pass）・`check-rubric.mjs`・`check-docs-links.mjs`・`status.mjs --check`・`check-structure.mjs`・`cd app && npm run build`
- version: 0.284.49
- 残件: Actions での初回の実行（セッションからの起動は 403。定時 21:41 UTC か User の手動）。実際の台帳と照合先の数え上げは Phase 4
