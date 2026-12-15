# 2026-12-13 — TS-001: レビューのお願いと非表示の戻り道の帯を消す

- version: 0.286.20 → **0.286.21**
- task: TS-001

User: 段階A で見つけた「今の製品では出ない2つ」は両方消す
- レビューのお願い: FeedbackPrompts.vue からシート・状態・CSS を外し、フィードバックだけにした。App.vue の呼び出しも外した。
  分析の event の許可（`review_prompt_shown`・`review_rated` と property の `completed_count_bucket`・`stars`・`positive`）を外し、
  `posthog-setup-checklist.md` の2行も外した。端末に残った値（`tanaoro_completed_count`・`tanaoro_review_prompted`）は FeedbackPrompts が開いたときに消す
- 非表示の戻り道の帯: `HideUndoBar.vue` とテスト・App.vue の呼び出し・`onHideItem` の `silent`・style.css の帯の CSS を外した。
  設定の「取込前に戻す」（SettingsModal の `.undo-btn`）が style.css から受けていた高さ・タップの色は SettingsModal に移し、見た目は変えない
- 検証: `cd app && npm run test:gate`（1,687 件）・`npm run test:ui`（723 件）・`npm run build`・`cd e2e && npm run test:gate`（42＋2 件）・`npx playwright test tests/hide-candidates.spec.js`（2 件）・`npm run shots`（11 枚・エラー0）・`check-structure`・`check-rules`・`check-docs-links`
- 次の一手: 5回目（入力）の前に、画面の E2E を関門に入れるかを決める（計画 §16-10・User の判断）
