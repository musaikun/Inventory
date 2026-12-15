# 2026-12-05 01:00 業務の一覧｜カレンダーを横で切り替え・閉じるときの動き（D-066・v0.264.0）

## User の依頼
- 横＝機能・表示の切り替え、縦＝同じ機能の中の送り。業務のカレンダーで横に払うと今日の一覧へ。今後の機能も同じ考えで
- 在庫・棚卸の行の左スワイプ（非表示）はもう少し考える → 品目・在庫のモードを横に払うのは保留。ほかを進める

## 変更
- `JournalPage.vue`: 上にタブ「一覧｜カレンダー」（`.jp-modes`）。`.jp-main` を横に払って切り替え（カレンダーで右→今日の一覧、一覧で左→カレンダー）。
  一覧は左から入って左へ抜ける、前後の日は縦（次の日は下から）。`DayTimeline.vue` の「カレンダー ›」ボタンはタブへ移したのでやめた
- `useSwipe.js`: `swipeExcluded`（入力欄・`data-no-swipe`・横に流れる列の中で始めた動きは切り替えに使わない）
- `utils/exitMotion.js`（新・`main.js` で入れる）: 閉じるときは逆向き。外された `.pt-page` は右へ、幕（`.modal-overlay`・`.pt-fade`）は薄れて中のシートは下へ・確認は沈む、`.pt-sheet` は下へ。
  MutationObserver で外された直後の要素を戻して動かし、280ms で消す（押せない・inert）。親ごと外れたとき・動きを減らす設定・自動操作のブラウザ（`navigator.webdriver`）では動かさない
- `style.css`: `.pt-out*` の動き
- テスト: JournalPage（タブ・横に払う）、exitMotion、swipeSurfaces に `.jp-main`。E2E same-day-stocktakes の「カレンダー ›」をタブへ
- docs: D-066 に閉じる動きと縦横の決まり、spec.md

## 検証
- `cd app && npx vitest run` 269 files / 2422 passed、`npm run build` 成功、docs検査 OK
- ローカル Worker＋ブラウザ（Pixel 7・webdriver を外して）で途中を撮影: 設定を閉じると右へ、棚卸のシートは下へ、一覧は左から、次の日は下から

## 残件（User の判断待ち）
- 品目・在庫のモードを横に払う（行の非表示の置き場所が決まってから）
- シートの中の前後送り（品目の情報・棚卸の数入力は今も左右）、ホームの2画面（今は上下）を横にするか
