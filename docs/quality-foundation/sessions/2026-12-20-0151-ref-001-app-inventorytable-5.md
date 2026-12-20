# 2026-12-20 01:51 REF-001 App 側 19回目: InventoryTable の5回目（並べ方を TS へ・本体を lang="ts" に）

- 依頼: User「5回め」
- テスト（5351361）: 並べ替えの部分に 26 の変異を当て、落ちなかった所を留めた。`InventoryTable.sort.test`（＋で並び替えを足す・同じ名前は止める・やめたら何もしない・付けられなければ知らせる・導線や名前が無くなったときの戻り方）、cells に分け先（導線・並び替え）・形の違う写真の割り当て・写真の列の幅・読み取り専用の ✎、maximize に「表の中の Esc は外へ伝えない」。移す前のコードで通る。残る2つは等価（＋は2つ埋まると出ない・読み取り専用は別の条件でも止まる）
- 移した（07d01d3）: 並べ方と絞り込みの選び方・プレビューの分け先を `useTableSort.ts` へ。ボタン1つの型（SegOpt）もそこに置く。使っていない import を外した。9 の変異を当て、全部落ちる
- 型（4d48092）: `useRowSwipeActions.js` → `.ts`（InventoryTable が受け取る型を決めるため。触った位置の無いタッチは何もしない。前は例外）。docs/spec.md の F-22 の参照先を直した
- 型（442d093）: InventoryTable を `lang="ts"` に。props・emits を型で宣言（既定値は前と同じ）。備考・前回の在庫は object で受けて絞る。写真の割り当てが文字でなければ大きく見る画面を開かない（前も絵は出なかった）。Vue の警告は前後で0件
- 結果: InventoryTable.vue 1,888（始め）→ 575 行。500 は切れなかった（props を型で書いた分 約 50 行増えた。残りは props の宣言 約 60・template 約 150・style 約 190）
- 検証: `test:gate`（1,891）・`test:ui`（932）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・画面の E2E 全部（72）
- version: 0.295.14
- 次: InventoryTable はここで一区切り（500 を切るなら、残りの style を表の見出しの部品と一緒に分ける）。次は SettingsModal・ConfirmModal
