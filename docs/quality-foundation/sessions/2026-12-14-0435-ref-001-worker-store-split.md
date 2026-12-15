# 2026-12-14 REF-001 Worker 側 回1〜3: storeHandler.js からやること・操作ログを分ける／BUG-002

- 依頼: User（REF-001 の Worker 側の2番目: worker/src の残る JS 4件の分割と TS 化。storeHandler.js から）
- 変更:
  - bf8308f7 やることの読み書きの今の動きを留めるテスト（`taskStore.sqlite.test.js` 12件）
  - ec17d8be 分け合う部品を `storeLimits.ts` へ（型付き）
  - 8b5344fc やることを `taskStore.ts` へ（型付き）
  - c2450a6d 操作ログを `auditStore.ts` へ（型付き）
  - どれも呼ぶ側は変えず、名前を storeHandler.js から再び出している。storeHandler.js は 2,564 → 2,138 行
- BUG-002（見つけて直した）: 147346af。品目名が `constructor`・`toString`・`__proto__` などだと `itemIdMapJson` の表に入らず、
  明細の item_id がその品目だけ NULL、操作ログの追記は毎回 503（同じ要求の他の行も保存されない）。表を Map で持つ（元 0da2a244）。
  App の `services/itemId.js` の `ensureItemIds` にも同じ形があり、BUG-003（App 側の担当）として task-list に積んだ
- 検証: 足したテストは直す前のコードで落ちる。worker typecheck 0・worker test 1,300・app typecheck 0・test:gate・build・
  E2E gate・画面の E2E 全部・check-structure・check-rules・check-docs-links・check-api-contract
- 本番: Worker の変更なので、User が Production Backend のボタンを押したときに出る
- version: 0.286.78
- 次: storeHandler.js の残り（在庫・設定・履歴・完了後の閲覧・セッション・発注・入出庫・snapshot・完了）を1つずつ
