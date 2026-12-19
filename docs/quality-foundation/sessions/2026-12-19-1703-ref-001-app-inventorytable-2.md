# 2026-12-19 17:03 REF-001 App 側 16回目: InventoryTable の2回目（開閉・固定の帯・キー移動・長押しを TS へ）

- 依頼: User「2回目を進めよう」
- テスト（dcf7f72）: 壊しても落ちなかった所（39か所中 25か所）を先に留めた。`InventoryTable.keynav.test`（次／前の品目・キー操作）・`InventoryTable.stuck.test`（上に固定する帯）・`InventoryTable.open.test`（人が開閉した並び・全部閉じるは今の並びだけ・絞り込み・別の棚卸の開閉の読み直し）・`InventoryTable.bulk.test` に5件。移す前のコードで通る。残る5か所は等価か画面から届かない所（開閉を残さない画面の保存・グループにしない並び・0品目の決定ボタンは押せない・払いかけの戻し）
- 移した（a97ed12）: `useGroupOpen.ts`（開閉・自動で開く・保存）・`useStuckBand.ts`（固定の帯）・`useTableKeyNav.ts`（キー移動）・`useBulkPick.ts`（長押しでまとめて）。props・emits・defineExpose は変えない。保存した開閉（sessionStorage）は unknown で受けて絞る。新しいファイルに 17 の変異を当て、16 が落ちる（残る1つは等価）
- 結果: InventoryTable.vue 1,421 → 1,207 行
- 検証: `test:gate`（1,891）・`test:ui`（894）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・画面の E2E 全部（72）
- version: 0.295.11
- 次: InventoryTable の3回目（価格・画像と、template・style を子の部品へ）か、SettingsModal・ConfirmModal
