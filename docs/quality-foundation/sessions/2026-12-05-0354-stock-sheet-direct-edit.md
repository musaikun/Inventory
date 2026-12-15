# 品目シートは押して直す・0 の確認・数の箱をそろえる・品目整理の文言（v0.269.0）

## User の依頼
- 左へ払って 0：もう入っている品目は「0 にしますか？」と確認
- 品目・在庫の情報シートの「編集する」「非表示」を消し、項目を押して直接直す
- 数の入力の前後送りは下から出さず、品目・在庫のシートと同じ横の切り替え
- 棚卸中はメニューの品目・在庫のアイコンの中に鍵
- 在庫・入出庫・発注点の数の箱：大きさを一番大きい状態にそろえ、位置も固定
- 品目整理の「仕入先などで分ける」→「並びを作成」、名前の例のチップは不要（主婦・個人でも分かる言葉）
- （意見を求められた）棚卸の長押しで複数選択 → 先に一括の操作を選ぶ案。実装は返事待ち

## 変更
- `App.vue` `onSwipeZero`: 数が入っていれば askConfirm。0 なら何もしない
- `ItemStockSheet.vue`: 名前・情報の各項目がボタン（`field` を出す）。写真は今の編集フォーム、下に「削除・統合など ›」。下のボタン帯を削除
- `StockPage.vue` `onField`: askText で1項目ずつ直す（空で消せる。名前は同名を止める）。`useConfig.patchItem` に `code`。`askConfirm.askText` に `allowEmpty`
- `ConfirmModal.vue`＋`App.vue`: 前後送りで開いたとき `slide`。幕とシートは出し直さず中身だけ横から（.24s・品目・在庫のシートと同じ）。
  `exitMotion._play` は `data-pt-swap` の入れ替えでは閉じる動きを出さない
- `HomeTop.vue`: 棚卸の最中は品目・在庫のアイコンの右下に鍵。品目整理の文言（並びを作成・分類の名前・作成する）、例のチップを削除
- `StockPage.vue`: 数の箱は 88×42 の固定。発注点も同じ箱（上に「今 N」、下に発注点）。− ＋ の場所は入出庫以外でも空けて位置をそろえた
- docs: decisions D-067 追記、spec F-22・用語、test-cases U-22

## 検証
- `cd app && npx vitest run` 267 files / 2410 passed、`npm run build` OK、docs検査 OK
- `cd e2e && npx playwright test --trace off` 54 passed＋直した `stock-ui.spec.js` 3 passed（`item-edit`・`item-merge`・`hide-candidates` を新しい操作に）
- スクリーンショットで入出庫・発注点の箱の大きさと位置がそろうこと、項目を押すと1項目の入力が出ることを確認

## 残件
- 棚卸の長押し → 一括操作（候補・あとで・0・任意の数）は User の返事待ち
- 参加者の非表示申請の受け側の片付け
