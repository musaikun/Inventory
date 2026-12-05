# 棚卸の長押しでまとめて（v0.270.0）

- User の依頼: 棚卸の行を長押しで複数選択。起動前に何を一括でするか選ぶ（非表示候補・あとで数える・0入力・任意の数）。セッション内だけ
- 変更:
  - `InventoryTable.vue`: 長押し0.5秒（8px動いたら取り消し）・右クリックで「まとめて」シート → 操作を選ぶ → 品目を押して選ぶ（長押しした品目は選択済み）→ 下の帯「N品目を 0 にする」等で `bulk` を emit。選ぶ丸は `.name-main::before`（名前の文字ノードを先頭に保つ。SessionDetailPage の検索testが firstChild を読む）。長押し直後の click は350msだけ捨てる
  - `App.vue`: `onBulk`。0・数は数が入っている品目をまとめて1回確かめ、競合中の品目は飛ばす。記録は `_setQtyDirect`（左スワイプの0と共通化）。あとで数える・候補は既にある品目を飛ばす
  - `ConfirmSheet.vue`: askText の `inputmode` を input に渡す（数を入れるで数字キーボード）
  - docs: D-067 追記、spec F-22（候補の導線から「品目の情報シート」を外し「行の長押し」へ）、test-cases U-22
- 検証（未commit作業ツリー、push前）: `cd app && npx vitest run` 268 files / 2415 passed、`npm run build` OK、`node scripts/check-docs-links.mjs` OK、`cd e2e && npx playwright test` 56 passed（`hide-candidates.spec.js` に長押しの数入力・あとで数えるを追加）。390px のスクショでシートと帯を確認
- 残件: 参加者の非表示申請の受け口（App.vue、未使用）の掃除。実機で長押しの長さとスクロールの取り違えを確認
