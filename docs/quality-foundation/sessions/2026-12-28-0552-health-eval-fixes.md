# 品質の評価と、測定で見つけた2件の直し

- version: 0.317.2
- task: HEALTH-001

- User「現在のこのプロジェクトを評価」。手元で 9bdc3111 を測った（総合 60.9・C。日次の issue は a16f4e20 で 62.1）
- G-SEC-4（認可・店の境界）が不合格: `/store/*/reminders`（23f6f39f で追加）が台帳にはあるが、
  `worker/test/authzSweep.sqlite.test.js` の DENY に無く、台帳の名前のテストが存在しなかった。GET・POST の2行を足した（100件通る）
- KM-06 が 12-13 から毎日不合格: バケットの STATUS.md は先頭に文書のプロパティ（`---`）が付くのに、1行目を読んでいた（cf0aaf28 から）。
  「# 状況」の行を読むよう直し、読む量を 400→2000 byte にした。基準は変えていない
- 検証: `node --test scripts/health/*.test.mjs e2e/scripts/*.test.mjs` 119 通る（app の依存なしでも）・`cd worker && npm test` 1572 通る
- 残り（評価で User へ）: CODE-02 は lint 1042 件で基準 915 を超えた（REF-001 の間に +127）。PERF-01 は本体 430KB（356 から増）。
  `OPS_READ_KEY` は未登録のまま（本番のエラーを読めない）。migration 0070 の本番適用はまだ
