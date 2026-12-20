# 2026-12-20 — REF-001 App 26回目: ManagerDashboard を分ける

- version: 0.295.28 → **0.295.29**
- task: REF-001

User: ManagerDashboard を分けよう
- テスト: `components/ManagerDashboard.parts.test.js`（16件）。要約（日付・曜日・前回比・時間・人数・品目数・詳細へ）・月の切り替えと選択肢の文・
  項目カードの数字・推移の棒・分類別・前回差（金額／数量・増加率・最小差・境目・並び・単価が無いとき）・ABC（境目の70%・90%）・埋め込み。
  今のコードで通り、わざと壊すと 34 中 34 で落ちる
- 分割: `ManagerDashboard.vue` 741 → 243。計算は `composables/useReportData.ts`（月の選び方・要約・推移・分類別・ABC・異常値）と
  `composables/useDiffAlert.ts`（前回差の条件と行）、カードは `utils/reportCards.ts`、書き方は `utils/reportFormat.ts`、
  画面は `ReportSummary.vue`・`ReportTrendView.vue`・`ReportGenreView.vue`・`ReportDiffView.vue`・`ReportAbcView.vue`。CSS も一緒に移した
  （親が `class="dash-section"` を渡すので DOM は同じ。カレンダーに無い棚卸・要確認の行で使う `.dash-alert-*` と `.dash-abc-desc` は親にも残した）
- 型: 先に `detectAnomalies` の JSDoc で前回は null を取ると書き、分けた後に本体を `lang="ts"` にした（別の commit）
- 画面: 一時的な vite の画面で旧と新を10場面（トップ・埋め込み・単価なし・推移・分類別・前回差の金額と数量・ABC・要確認・カレンダーに無い棚卸）撮り、画素まで同じ
- 検証: `test:gate`（1,987）・`test:ui`（1,166）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・E2E（72 通過）
- 次: 分割の残りは ChatModal・SyncModal・StockPage・SessionListPage の残り（発注基準の行・restorers）
