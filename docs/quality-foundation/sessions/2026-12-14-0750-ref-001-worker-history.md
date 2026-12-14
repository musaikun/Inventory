# 2026-12-14 REF-001 Worker 側 回8: 記録と snapshot の canonical 化を分ける

- 依頼: User（REF-001 の Worker 側。storeHandler.js の続き）
- 変更: 71901788 記録（store_history）の読む・書く・消すと、完了・過去取込が同じ batch に載せる文（snapshot・claim の条件・revision の読み戻し）を `historyStore.ts` へ（型付き）。
  8312d92d 完了した棚卸の snapshot を検証済みの明細から組み直す `_canonicalStockSnapshot` を `snapshotCanonical.ts` へ（型付き）。
  storeHandler.js は 1,110 → 644 行。経路・D1・応答は変えていない
- 検証: worker typecheck 0・worker test 1,313・app typecheck 0・test:gate 1,790・build・E2E gate・画面の E2E 全部・
  check-structure・check-rules・check-docs-links・check-api-contract
- 本番: Worker の変更なので、User が Production Backend のボタンを押したときに出る
- version: 0.286.85
- 次: 完了（handleSessionComplete）を分ける → storeHandler.js を 500 行以下にして .ts へ改名
