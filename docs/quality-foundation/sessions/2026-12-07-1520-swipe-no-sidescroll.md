# 2026-12-07 — 行スワイプで表ごと横にずれ、払いが取り消される

- version: 0.280.3（patch）
- User 依頼: 発注のセッションで行を払う動画（2026-12-08 0:07 端末時刻）。「離すと 発注 0」が出ても決まらず、表ごと横にずれる。何度かやり直してやっと決まる

## 原因

- 行の一覧の枠（`.inv-scroll`）は `overflow-y: auto` で、横も auto になっていた。払った行が右へはみ出すと枠が横にスクロールできる状態（実測で 165px）になり、
  ブラウザが指を横スクロールに取る → touchcancel で払いが取り消され、枠だけ横にずれて残った

## 変更

- `InventoryTable.vue`: `.inv-scroll` を `overflow-x: hidden; touch-action: pan-y`、表を `overflow-x: clip`（はみ出しで横幅が増えない）
- `SessionListPage.home.test.js`: ルーティンのテストが全体実行で5秒を越えたので、ページを1回だけ組むように分けた（無いときの確認は骨組みのテストへ）
- docs: spec F-22

## 検証

- 一時の spec（タッチの端末・CDP のタッチ操作）: 払っている間の横のはみ出し 165px → 0。右・左とも離すと決まる（あとで／0 の確認）
- app: eslint OK・vitest 2367 passed・build OK・docs検査 OK・E2E 全件 65 passed
- 実機の指のジェスチャは再現できないため、User に実機で確かめてもらう
