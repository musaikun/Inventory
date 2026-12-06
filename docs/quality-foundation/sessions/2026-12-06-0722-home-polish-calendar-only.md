# 2026-12-06 — ホームのすっきり化・業務はカレンダーだけ・棚卸画面の残骸を消す

- version: 0.273.1（patch）
- User 依頼（v0.273.0 を実機で見て）:
  - 残りの件数と、下の＋・カレンダーのボタンは止めて、見切れないように
  - カレンダーを開くと一覧（タブ）が残っているので消す
  - ホームは欄のくくりはよいが、さらに外の枠でくくっていて窮屈。もっとスタイリッシュに
  - 棚卸画面の使われていない「品目を編集」フォームを消す
- User への回答: オーナーは全員の業務を直す・消す・戻すことができる（`shared/taskRights.js` の `canEdit` は `me.owner` で通る）

## 変更

- `HomeTop.vue`: 本日の状況を「上の残り n件（止める）＋欄の一覧（`.ht-list` だけスクロール）」に。外の白い枠をやめ、
  欄は見出しとカード（左に欄の色の線・影だけ）。＋とカレンダーは本日の状況の右下に浮かせる（`position: absolute`・下に余白）
- `JournalPage.vue`: 一覧／カレンダーのタブと横に払う切り替えをやめ、カレンダーだけ。日を押すとその日の中身。
  `DayTimeline.vue` に「‹」（カレンダーへ）。その日は層 `day:YYYY-MM-DD`（業務の層は `sub:calendar` だけ）で、端末の戻るはカレンダーへ、再読み込みはその日のまま
- `App.vue`・`style.css`: 開かれなくなった棚卸画面の「品目を追加／編集」フォーム（`editingItem`・`submitNewItem` など）と CSS を消す。
  未登録のバーコードは知らせるだけ（バーコードの入口は `BARCODE_BUTTON = false` で出していない）
- docs: spec（ホーム・業務）、decisions D-070 に追記

## 検証

- `cd app && npm run lint` OK・`npx vitest run` 269 files / 2351 passed・`npm run build` OK
- 画面の確認: E2E の仕組みで店を作り、400×860 で ホーム・ホームの下端・カレンダー・日の画面 を撮って確かめた（一時 spec は消した）
- E2E 全件 `npx playwright test --trace off`: 63 passed・1 failed（same-day-stocktakes が一覧のタブを探していた）→ 直して単独 1 passed。前回の gate で ledger が1回落ち、単独の再実行で 2 passed

## 残件

- 「順番を決めませんか？」の動きは入れない（User: モックだけのもの）
