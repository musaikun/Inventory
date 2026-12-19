# 2026-12-19 17:50 REF-001 App 側 17回目: InventoryTable の3回目（金額を TS へ・発注の枠とまとめてのシートを子の部品へ）

- 依頼: User「3回目を進めよう」
- テスト（a89e06f）: 金額の列・小計・合計・発注の枠・まとめてのシートに 31 の変異を当て、壊しても落ちなかった所を `InventoryTable.money.test`（10件）で留めた。移す前のコードで通る。残る2か所は等価（発注の枠は発注のときしか出ない・表示で丸め直す）。気づいた今の動き: 発注した人の名前は、数を 0 にした行にも出る（直していない）
- 移した（f6be740）: `useTableMoney.ts`（金額の列・合計・小計・発注した人・発注数の単位）・`OrderQtyBox.vue`（発注と在庫の枠）・`BulkPickSheet.vue`（長押しでまとめて のシートと帯）。CSS は部品と一緒に移した。外から来る数は unknown で受けて絞る。新しいファイルに 17 の変異を当て、全部落ちる
- 見た目: 移す前と後の表を同じブラウザで並べて撮り（発注の枠の4通り・金額・合計・まとめてのシートと帯）、3枚ともピクセルまで同じ。撮影用の一時ファイルは消した
- 結果: InventoryTable.vue 1,207 → 1,086 行
- 検証: `test:gate`（1,891）・`test:ui`（904）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・画面の E2E 全部（72）
- version: 0.295.12
- 次: InventoryTable の4回目（品目の行と表の見出し・並べ替えのツールバーを子の部品へ。style の残り約 500 行が一緒に動く）か、SettingsModal・ConfirmModal
