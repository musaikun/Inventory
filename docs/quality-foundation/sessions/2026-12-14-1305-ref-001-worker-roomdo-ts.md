# 2026-12-14 REF-001 Worker 側 回13: RoomDO を役目ごとに分けて RoomDO.ts へ

- 依頼: REF-001 の Worker 側（User）。RoomDO.js を役目ごとに 500 行以下の .ts へ分けて型を付ける。使用量の上限で止まった所から再開
- 変更:
  - 381c0983: 操作ログのチャンク保存・旧形式の移し替え・上限での切り捨て・在庫の版をテストに留めた
  - 85b979d7・20575a15: 操作ログと D1 への控え（`roomAudit.ts`）、配信と接続の状態（`roomPeers.ts`）、ホストの確かめ（`roomAuth.ts`）
  - 0346cb18・68db6378・0b8bc434・fbefaf98: メッセージの処理を `roomChatMsgs.ts`・`roomItemMsgs.ts`・`roomSessionMsgs.ts`・`roomJoin.ts` へ（`RoomCore` を受ける関数）
  - e38da3bb: 残りに型を付けて `RoomDO.ts` へ改名（339 行）。worker/src の製品コードに JS は残らない。参照（AGENTS.md・芯の台帳・sync-spec ほか）も直した
  - aa867eef: 種類の突き合わせのテストが room*.ts も読む
  - d215169a（shared）: `RoomUpdateMsg`・`RoomRemoveMsg`・`RoomOrderUpdateMsg`・`RoomOrderRemoveMsg` の品目名・単位・入れた人を unknown に（送る側の型だけ。App が受ける型は前から unknown）。**App 側へ User 経由で知らせる**
  - bd7a30c1: 芯の台帳（QA-03）に分けた room*.ts・ownTable.ts を足した（広げる変更）
  - 経路・D1・DO の約束（保存の形・メッセージの形・順番）は変えていない
- 検証: worker typecheck 0・worker test 1,333・app typecheck 0・test:gate 1,798・build・E2E gate 42+2・画面の E2E 全部 72・check-structure・check-rules・check-docs-links・check-api-contract・scripts/health のテスト 111
- version: 0.286.92
- 残件: Worker の残る JS 4件は終わった（本番に出るのは User の Production Backend のボタンのとき）。次は App の取込の純粋な処理（pdfGrid.js・itemImport.js と utils の部品。REF-001 の記録に対象を書いた）
