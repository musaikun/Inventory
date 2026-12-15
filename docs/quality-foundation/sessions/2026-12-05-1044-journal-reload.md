# 2026-12-05 — 業務の一覧・カレンダーも再読み込みで残す

- version: 0.272.2（patch）
- User の依頼: 「業務の一覧とカレンダーも再読み込みで残して」

## 変更

- `JournalPage.vue`: 今見ている面を `journalView`（'list/YYYY-MM-DD' | 'cal'）として出す
- `SessionListPage.vue`: 業務の層の名前を `sub:calendar/list/<日付>` / `sub:calendar/cal` に。再読み込みでその面（一覧はその日）を開き直す
- テスト: `App.reloadPage.test.js` に1件、E2E `back-button.spec.js` の業務の再読み込みに一覧・カレンダーの確認
- docs: D-068・spec（ホーム/画面）

## 検証

- `cd app && npx vitest run`・`npm run build`・`node scripts/check-docs-links.mjs`: 266 files / 2394 passed・build OK・docs検査 OK
- `cd e2e && npx playwright test tests/back-button.spec.js --trace off` 5 passed

## 残件

- 実機（Android Chrome）で再読み込みを確かめる
