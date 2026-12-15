# 2026-12-10 09:10 Harness Engineering の B: コードの形の検査

- 依頼: User「アプリを継続的に、安全かつ効率的に作り続ける仕組みを今のうちに」。Harness Engineering の観点で評価し、
  弱い所 A〜D を示した。User は B・C から了承、行数の上限は任せる
- 変更: `scripts/check-structure.mjs`（新しいファイル500行まで・既存33件は `structure-baseline.json` の行数から増やさない・依存の向き）。
  ci.yml の docs job と develop-preview の Worker job に関門として追加。AGENTS・ci-cd・testing に書いた。HARN-001 を立てた
- 検証: 3つの壊し方（shared→app、記録+1行、-1行で記録を下げない）で NG。`npm run build`、`check-docs-links.mjs`、`status.mjs --check`
- version: 0.284.38
- 残件: HARN-001 の C（画面を撮る1コマンド）・D・A
