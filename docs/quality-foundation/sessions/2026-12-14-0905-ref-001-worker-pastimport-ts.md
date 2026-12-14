# 2026-12-14 REF-001 Worker 側 回10: pastImport を TS へ

- 依頼: REF-001 の Worker 側（User）。worker/src の残る JS を役目ごとに 500 行以下の .ts へ移して型を付ける
- 変更:
  - d0f338bb: `pastImport.js` から明細の検証・取込の ID を `pastImportRows.ts`、要求台帳（再送・競合の解決）を `pastImportLedger.ts` へ移し型を付けた。`d1Rows.ts` に `ImportBatchRequestRow`
  - d5138f26: 残り（取込・取消の経路）に型を付けて `pastImport.ts` へ改名（684 → 366 行）。本文は `getField` で読み、既定値は undefined のときだけ（JS の分割代入と同じ）
  - 経路・D1・DO の約束は変えていない
- 検証: worker typecheck 0・worker test 1,313・app typecheck 0・test:gate 1,790・build・E2E gate 42+2・画面の E2E 全部 72・check-structure・check-rules・check-docs-links・check-api-contract
- version: 0.286.87
- 残件: `index.js`（経路の表を役目ごとの .ts へ分けてから改名）、`RoomDO.js`、App の取込の純粋な処理
