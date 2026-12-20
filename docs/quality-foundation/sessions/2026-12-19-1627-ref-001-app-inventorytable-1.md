# 2026-12-19 16:27 REF-001 App 側 15回目: InventoryTable の1回目（使われていない機能を消し、行の組み立てを TS へ）

- 依頼: User「InventoryTable を分けよう」。あわせて「残りの大きな画面をほかのセッションに任せて危ないか」を相談（答え: ファイルの家族ごとに分ければ危なくない。InventoryTable とそれを使う画面、ConfirmModal と SessionQtySheet、SettingsModal と App.vue、取り込みの家族を同時に触らない）
- 消した（1fdf4cf）: InventoryTable の使われていない機能。五十音の並び（選択肢に無く選べない）・`hiddenTabs`（非表示設定品目・非表示にした順のチップ）・`swipeTabs`（払ってタブを切り替える）。どの画面も渡していない。DM-001 の実機確認の該当3項目に「消した」と書き添えた
- 移した（3d3b001）: 行の組み立て（範囲・非表示・絞り込み・入力済み／未入力・分類／並び替え／導線のグループの並びと帯の件数）を `composables/useInventoryRows.ts`（299 行）へ型を付けて。3つあったグループの件数の数え方を1つにまとめた。分類は文字のときだけグループの名前にする（文字でない分類は前は並べるときに例外で表ごと出なかった）
- テスト: 壊しても落ちなかった所（31か所中 16か所。うち五十音の5か所は使われていない所）を `InventoryTable.rows.test` で先に留めた（6e7e496）。移す前のコードで通る
- 結果: InventoryTable.vue 1,888 → 1,421 行（script 約 540・template 約 300・style 約 580）
- 検証: `test:gate`（1,891）・`test:ui`（874）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・画面の E2E 全部（72）
- version: 0.295.10
- 次: InventoryTable の2回目（グループの開閉と上に固定する帯・長押しでまとめて・キーボードの移動を composable へ。style は子の部品に分けるときに一緒に動かす）
