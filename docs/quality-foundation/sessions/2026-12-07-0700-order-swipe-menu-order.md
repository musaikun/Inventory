# 2026-12-07 — 発注の行スワイプ・メニューの並べ替え（端末ごと）

- version: 0.277.0（minor）
- User 依頼（20件の続き）: 発注のセッションにも行スワイプ（左＝発注数 0・右＝あとで）。メニューのアイコンを端末ごとに並べ替え（理由なし）

## 変更

- `InventoryTable.vue`・`App.vue`: 発注モードでも払える。左は `_swipeOrderZero`（発注数が入っていれば確かめて 0 で確定）、右は「あとで」の印
- `utils/menuOrder.js`（新）・`storageKeys.menuOrder`（`_menu_order_v1`）: 並びの読み書き・知らないキーは後ろへ
- `HomeTop.vue`: アイコンを長押し（550ms）で並べ替え。押さえたまま動かす・「初めの並び」「完了」・戻るで終わる。初めと同じ並びなら保存を消す
- docs: spec（ホーム・F-22）、decisions（D-070 に2行）

## 検証

- `cd app && npx eslint src` OK・`npx vitest run` 2360 passed・`npm run build` OK・docs検査 OK
- E2E 全件 64 passed。並べ替えは一時の spec で、長押し→動かす→再読み込みでも履歴が先頭のままを確かめた（spec は消した）
- 前の commit d9cf9da の CI・Develop Pages Preview は success

## 残件

- 済んだ業務の取り消し（理由を書かせるかを User に確認中）、定期業務の実施の表、スワイプの説明アニメーション。「品目情報がない」は保留
