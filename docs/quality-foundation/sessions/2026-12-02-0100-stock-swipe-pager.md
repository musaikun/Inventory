# 2026-12-02 在庫タブ: 左スワイプで非表示・品目の詳細の前後送り（v0.239.0）

- User: 在庫の非表示の操作を棚卸・品目整理とそろえる（左スワイプ＋元に戻す）。品目の詳細で左右スワイプすると前後の品目へ（モック https://claude.ai/artifact/BVynCT6tmqVzc3B5nyPdKG）。一覧の行のスワイプ＝非表示、詳細の中のスワイプ＝前後、で合意
- 変更: `InventoryTable.vue`（`swipeHide` で品目を管理しない画面でも左スワイプで非表示・`getVisibleItems` を公開）、`StockPage.vue`（行のスワイプで非表示＋お知らせ「元に戻す」8秒・詳細の前後と「n / 全体」）、
  `ItemStockSheet.vue`（上の ‹ 前・次 ›、左右スワイプ、入れかけの入出庫があるときは動かさない、移ったら入力を戻す）
- test: E2E `stock-ui.spec.js`（2）・`stockHelpers.swipe`（タッチの動きを起こす）
- 検証: `cd app && npm test` 257 files・2360 pass ／ `npm run build` OK ／ `cd e2e && npx playwright test tests/stock-ui.spec.js` 2 passed
- 次: スタッフの招待（権限を選んで招待・肩書きをやめる）→ 履歴（一覧・色のタグ・破棄24時間・削除した業務）
