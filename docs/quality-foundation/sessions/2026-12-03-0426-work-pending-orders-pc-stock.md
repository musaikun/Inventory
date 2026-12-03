# 業務に未入庫の発注・品目・在庫のPC表示（0.249.1）

## User の依頼
- まだ入庫していない発注の知らせを、業務の画面にも出す
- PC版で品目・在庫の表が中央で細くなる（画像）。今後もPC表示を毎回最適化する

## 原因
- PC（`body.dt-shell`）の `.inventory-section { margin-inline: auto; max-width }` が、品目・在庫の縦並び（flex column）の `.sp-body` の中で中身の幅まで縮んでいた（1440px幅で表が336px）
- 記録の帯 `.sp-bar` が `left:0; width:100vw` で左のメニューに重なる

## 変更
- `JournalPage.vue`: 「まだ入庫していない発注 ◯件」を月の上と今日の一覧（`DayTimeline` の `notice` slot）に。入出庫の権限あり・棚卸の最中でないときだけ。押すと `receiveOrder`
- `SessionListPage.vue`: `receiveOrder` → 品目・在庫を開いて `StockPage.importOrder`（expose 追加）
- `style.css`（dt-shell）: 品目・在庫の表を幅いっぱい、上の段（切替・検索・絞り込み・発注の知らせ）を同じ幅、帯はメニューの右から
- spec.md F-12 に追記

## 検証
- `cd app && npx vitest run` 259 files / 2369 passed
- `cd app && npm run build` OK、`node scripts/check-docs-links.mjs` OK
- E2E `stock-ui` `stock-movements` `same-day-stocktakes` 5 passed（業務→入庫のテストを追加）
- 1440×900 と 375×760 のスクショで確認

## 残件
- 他の画面のPC表示も、UIを触るたびに 1440px で確認する
