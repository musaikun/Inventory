# 2026-12-20 REF-001 取込 1回目: usePdfImporter を分けて TS へ

- 依頼: User「取込の画面を引き受けて進めて」
- テスト（93c2ec2）: `usePdfImporter.parse.test`（Excel のテンプレートと業者の帳票・90 度回した PDF の帳票・汎用の読み方へ回す条件・取り消しと失敗の文・別名）。移す前のコードで通る。35 の変異のうち 33 が落ちる。残る2つは等価
- 移した（d6ef638）: `utils/excelItems.ts`・`utils/pdfRotatedSheet.ts`・`utils/itemAliasCsv.ts`、`usePdfImporter.ts` は pdfjs の読み込みとページ読みだけ（116 行）。呼ぶ側と vi.mock は変えていない
- 検証: app `npm run typecheck`・`npm run test:gate`（1,903）・`npm run build`・eslint・`node scripts/check-structure.mjs`・`node scripts/check-rules.mjs`・`node scripts/check-docs-links.mjs`。結果はすべて通った
- version: 0.295.19
- 次: PDF の取込画面（PdfImporterModal 512・PdfGridSetup 511・PdfPageViewer）
