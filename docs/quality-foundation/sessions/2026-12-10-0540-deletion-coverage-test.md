# 2026-12-10 05:40 アカウント削除の漏れを検査で見つける（v0.284.30）

- 依頼（User）: 文書運用の診断（4つの公開事例）の改善案①「から実装して」
- なぜ: 同日の見直しで、削除の契約（`account-deletion-contract.md`）から7つの表が抜けていたのを人が見つけた。新しい表を足したときに削除の処理・契約・プライバシーを直す決まりが checklist に無く、全部の表を見るテストも無かった

## 変更

- `worker/test/accountDeletionCoverage.test.js`（新規・全 migration を当てた本物の SQLite）
  1. すべての表が `accountDeletion.js` で消される（`DELETE FROM`/`UPDATE`）か、`KEEP` に理由つき（ip_attempts・ledger_cursor・account_deletion_receipts・push_sent）
  2. すべての表が `account-deletion-contract.md` に載っている
  3. `shop_code` を持つ全部の表に2つの店の行を入れ、`deletionStatements` を実際に流すと、消す店の行は全部消え（stores は匿名の墓標）、別の店の行は1行も消えない
- `worker/src/accountDeletion.js`: `deletionStatements` を export（テスト用。挙動は変えない）
- `account-deletion-contract.md`: Data map に `account_deletion_receipts` を名前で載せ、表を足したときの手順を1行
- `feature-checklist.md` §2: 新しい D1 の表の項目

## 検証

- 壊して落ちるか: client_errors の DELETE を消す → 1 と 3 が落ちる／task_notes の DELETE に `OR 1` → 3 が「別の店の行まで消した」で落ちる／仮の migration で表を足す → 1〜3 が落ちる。戻して全部通る
- `cd worker && npm test` 80 files・903 passed（lint 込み）
- `node scripts/check-docs-links.mjs` OK・`node scripts/status.mjs --check` OK・`cd app && npm run build`

## 残件

- 改善案②（文書の数値と constants.js の突き合わせ）・③（判断記録に「結果」）は User の指示待ち
