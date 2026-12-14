# 2026-12-14 REF-001 Worker 側 回12: RoomDO の設定の正規化を TS へ・BUG-008

- 依頼: REF-001 の Worker 側（User）。RoomDO.js を役目ごとに 500 行以下の .ts へ分けて型を付ける
- 変更:
  - ee392ce4: normalizeConfig・keepImagesFromPrevious・canGrantHost の今の動きをテストに留めた（roomConfig.test.js）
  - 5c68946f: それらと備考・発注の予定の正規化を `roomConfig.ts` へ移して型を付けた。新旧を乱数の入力 5,000 件で突き合わせて一致
  - a8d7efb5: BUG-008 を直した。ルームの在庫・発注・備考・再数の印・ゲストの記録 ID の表を原型の無い物（`ownTable.ts`）で読み書きする（元 fef8cb0d・c20c6107）
  - 経路・D1・DO の約束（保存の形・メッセージの形）は変えていない
- 検証: worker typecheck 0・worker test 1,329・app typecheck 0・test:gate 1,798・build・E2E gate 42+2・画面の E2E 全部 72・check-structure・check-rules・check-docs-links・check-api-contract
- version: 0.286.91
- 残件: RoomDO.js 1,238 行。次は操作ログの保存と D1 への控えを `roomAudit.ts` へ（写しで下書き済み）、その後に参加者への配信・ホストの確かめ・メッセージの処理を種類ごとに分けて `RoomDO.ts` へ
