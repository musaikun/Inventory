# 2026-12-05 03:00 ホームの2画面を横に（D-066・v0.265.0）

## User の依頼
- ホームの2画面（本日の状況・メニュー）も横に

## 変更
- `HomeTop.vue`: 2画面を横の scroll-snap に（以前は縦）。上にタブ「本日の状況｜メニュー」（業務・品目・在庫と同じ形）。
  下端の「メニュー ⌄」・上端の「本日の状況 ⌃」・右端の点（`.ht-dots`）はタブに置き換えてやめた。縦のときの切れ目のぼかし（`.scrolled`）もやめた。
  前に見ていた面を覚える（`homePage`）のは今まで通り。PC（1024px以上）は今まで通り2つを並べ、タブは出さない
- テスト: SessionListPage.home（タブ）、E2E same-day-stocktakes（本日の状況のタブ）
- docs: spec.md・D-066

## 検証
- `cd app && npx vitest run` 269 files / 2423 passed、`npm run build` 成功、docs検査 OK
- ローカル Worker＋ブラウザで、タブで横に動き1画面ずつ止まるのを撮影
- E2E 全54件成功
