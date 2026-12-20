# 2026-12-19 18:42 REF-001 App 側 18回目: InventoryTable の4回目（品目の行・グループの帯・並べ替えのボタンを子の部品へ）

- 依頼: User「４回目をたのむ」
- テスト（a3367e2）: 行の中身（入力中・競合中・備考・手で足した品目の編集と削除・あとで・追加・ヒント・写真・数）、プレビュー、グループの帯、並べ替えと絞り込みのボタン、件数、0件のときの言葉を `InventoryTable.cells.test`（20件）で留めた。テンプレートに 37 の変異を当て、全部落ちる（落ちなかった2つはテストを足して落ちるようにした）。移す前のコードで通る
- 分けた（dab0ca0）: `TableItemRow.vue`（行の中身。行の印とタップ・キー・払う・長押しは親が tr に付ける）・`GroupBand.vue`（グループの行と上に固定する帯で同じ中身）・`TableToolbar.vue`（並べ替えと絞り込み）。CSS は部品と一緒に移した。数の欄（qty）と絞り込み（filters）の差し替えは親から渡す。新しい部品に 15 の変異を当て、全部落ちる
- 見た目: 移す前と後を同じブラウザで並べて9場面を撮り（導線・分類・並び替え・削除の確かめ・まとめて選ぶ・払っている途中・プレビュー2通り・上に固定する帯）、払う操作のお手本（時間で動く）を除いてピクセルまで同じ。写真の丸は撮影の環境で URL が作れず「no image」だけ（テストで押さえた）。撮影用の一時ファイルは消した
- 結果: InventoryTable.vue 1,086 → 626 行（まだ JS。script 約 230・template 約 150・style 約 190）
- 検証: `test:gate`（1,891）・`test:ui`（923）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・画面の E2E 全部（72）
- version: 0.295.13
- 次: InventoryTable を `lang="ts"` にして並べ替えの選び方を `useTableSort.ts` へ（これで 500 行を切る見込み）か、SettingsModal・ConfirmModal
