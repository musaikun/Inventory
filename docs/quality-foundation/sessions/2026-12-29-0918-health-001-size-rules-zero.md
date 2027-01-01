# 関数の大きさの警告を 0 にして関門にする

- task: HEALTH-001（CODE-02）
- version: 0.325.2 → 0.325.3 → **0.325.4**

- User「OK、残りの164件も0にしよう」
- 関数の大きさの4規則（80 行・複雑さ 20・入れ子 4 段・引数 5 個）の警告を 164 → 0 にした。Worker・shared・app の services・utils・composables・画面の部品の順
  - 大きい composable は、状態を `_xSetup()` に集めて関数を外へ出し（先頭の引数 `ax` で状態を受ける）、`let` の値は `lv` にまとめた。中の関数を使って作る状態は `_xLate(ax)`
  - 宣言が長く並ぶ setup は A・B・C の段に分けた（前の段の結果を受ける）。`useSessionFlow` は watch の登録の順を変えずに5つの段に分け、後の段の関数は `fw` を通して呼ぶ
  - 外すときに同じ関数が要る visibilitychange の受け手（`useInventoryPersist`・`useSessionLauncher`）は、付けたときの関数を持っておいて外す
  - 引数を 1つにまとめた: `markChecklistItem(cl, { date, slot }, …)`・`buildSnapshot(inv, tables, opts)`・`buildTask(head, opts, who)`・`openMapperFromText(…, { pdfFile, pdf, pdfPages })` など。呼び出し側とテストも同じ形
  - 500 行を越えないよう `groupWheelPoints.ts`・`taskEdit.ts`・`itemImportRows.ts` を分けた
- 関門: 4規則を `shared/bugPatterns.mjs` の `sizeRules` に置き、app・worker・shared の lint でエラーにした。CODE-02 の数え方（`lintWarnings.mjs` の `SIZE_RULES`）も同じ値を読む。基準値 `quality/lint-baseline.json` は 0
- 文書: `standards/code-structure.md`・`standards/testing.md`・`health-assessment.md`
- 検証: 各段で app の型の検査・lint・関係するテスト。最後に app の全テスト 3759 件が通過・`lintWarnings.mjs` が total 0。0.325.3（8b198c4b）は CI の全 workflow が success。0.325.4 は下の push の後に wait-ci
- 残り: 動きは変えていないつもりだが、画面の実機の確認はしていない（記録の封の確かめ・PDF 取込・棚卸の完了の流れは単体テストと型の検査だけ）
