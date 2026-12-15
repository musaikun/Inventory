# 2026-12-14 07:31 REF-001 App 側 3回目: useConfig を 500 行以下に・BUG-003

- 依頼: User「いこう」（REF-001 の App 側を続ける）
- 変更: BUG-003（品目名が constructor・__proto__ などだと品目の ID が付かない・itemIdOf が関数を返す）を Map と Object.hasOwn で直した（落ちるテストを先に）。
  取込を `configImport.ts`、取込計画の形を `utils/importPlan.ts`（JS の buildImportPlan に JSDoc）、品目リスト全体の操作を `configList.ts` へ。useConfig.js 812 → 492 行
- 検証: `test:gate`（1,790）・`test:ui`（862）・typecheck・check-structure・画面の E2E 全部（72）
- version: 0.286.82
- 次: useConfig.js を TS へ（読み込みの値を unknown で受けて絞る）。lessons に「名前をキーにする表」の決まりを足した。品目リストの他の表（単価・単位など）は同じ形のまま
- もう一方へ: `utils/itemImport.js` の buildImportPlan に JSDoc を1行（空行を置き換え）付けた。TS にするときは `utils/importPlan.ts` の型を戻り値として検査する
