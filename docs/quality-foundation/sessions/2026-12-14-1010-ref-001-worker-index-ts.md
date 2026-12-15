# 2026-12-14 REF-001 Worker 側 回11: index.js を役目ごとの経路の表に分けて TS へ・BUG-007

- 依頼: REF-001 の Worker 側（User）。worker/src の残る JS を役目ごとに 500 行以下の .ts へ移して型を付ける
- 変更:
  - 2f5c0722: `unknownField` に `setField`（v.k = x と同じ）・`objectOrThrow`（v.k で読む前に物へ）。JS と同じ結果をテストで留めた
  - ed0cadd9: 経路を数える検査が、入口と入口が import する `./xxxRoutes.js` を読む（`scripts/sourceFiles.mjs` の `workerRouteSource`）。分けた先が読めなければ例外
  - 95d95f8f・194bd163・df769e8e・ff435688: 店の経路を `storeDataRoutes.ts`・`storeStaffRoutes.ts`・`storeSessionRoutes.ts`・`storeTaskRoutes.ts` へ移して型を付けた（順は同じ）
  - b841c9ae: `index.js`（372 行）を `index.ts` へ改名して型を付けた。wrangler.toml の main・AGENTS.md・api-design・security-review ほか現行の文書を直した
  - 4a882119: BUG-007 を直した（チェック表の印を Object.hasOwn で読み、defineProperty で書く。元 0a7f5cce）
  - 経路・D1・DO の約束は変えていない。入口の改名（ts-migration-plan §7 CDX-03）: 経路の突き合わせは今の版と本番の版（index.js）の両向きで通る
- 検証: worker typecheck 0・worker test 1,317・app typecheck 0・test:gate 1,798・build・E2E gate 42+2・画面の E2E 全部 72（改名まで）・E2E core 40（BUG-007 の後）・check-structure・check-rules・check-docs-links・check-api-contract
- version: 0.286.89
- 残件: `RoomDO.js`（1,373 行。設定の正規化などの純粋な関数から `roomConfig.ts` へ）、App の取込の純粋な処理（pdfGrid・itemImport）
- App 側へ: Worker の入口が `worker/src/index.ts` になった（経路の形は変わらない）
