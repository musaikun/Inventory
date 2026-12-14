# 2026-12-14 REF-001 Worker 側 回7: 進行中の在庫を分ける／BUG-006

- 依頼: User（REF-001 の Worker 側。storeHandler.js の続き）
- 変更: e6827613 進行中の在庫の読み書きと重ね合わせを `inventoryStore.ts` へ（型付き）。`unknownField` に `lessThan`・`spreadOf`・`entriesOf`（JS の `<`・`{...v}`・`Object.entries` と同じ）と、その同じさのテスト。
  storeHandler.js は 1,199 → 1,110 行
- BUG-006（見つけて直した）: 1bc97184。同じセッションの端末どうしの在庫の重ね合わせが、品目名で引く表を `{}` で持っていたので、品目名が `__proto__` の品目は消え、
  `constructor`・`toString` などは別のブラウザで未入力に戻しても消えなかった。Map で持って最後に JSON の形へ戻す（元 d431fed6・62546129）。
  App の `useInventory.js` の `removedAt` なども品目名で引く `{}` の表のまま（App 側の担当。User 経由で知らせる）
- 検証: 足したテストは直す前のコードで落ちる。worker typecheck 0・worker test 1,313・app typecheck 0・test:gate・build・E2E gate・画面の E2E 全部・
  check-structure・check-rules・check-docs-links・check-api-contract
- 本番: Worker の変更なので、User が Production Backend のボタンを押したときに出る
- version: 0.286.83
- 次: 記録（store_history）を分ける → snapshot の canonical 化 → 完了
