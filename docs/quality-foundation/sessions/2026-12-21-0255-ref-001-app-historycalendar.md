# 2026-12-21 — REF-001 App 33回目: HistoryCalendar を分ける

- version: 0.295.45 → **0.295.46**
- task: REF-001

User: 「HistoryCalendar を分けよう」
- テスト（先に・旧コードで通る）: `HistoryCalendar.list.test.js`（一覧の行の中身・並び・月見出し・絞り込み・金額を隠す・切り替え 5本）と
  `HistoryCalendar.grid.test.js`（帯・連休の線・年をまたぐ月送り・今日と選んだ日・取込の日・メモと天気とやり残し・のぞき 7本）。
  わざと壊した50件のうち、今までのテストは26件、足した後は48件を見つける（残り2件は UTC で回るテストでは同じ結果になる日付だけの値と、前の空白だけの違い）
- 分割: `HistoryCalendar.vue` 571 → 329（大きなファイルの記録から外れた）。一覧を `HistoryList.vue`、記録を日付ごとに束ねて行の中身を出すのを
  `composables/useHistoryRecords.ts`、日付の数え方とマスの見た目（帯・連休の線・ドットの数）を `services/historyDays.ts` へ。新しいファイルは TS で、
  外から来る記録は `isRecord` で絞る。入出庫の種類が入庫・出庫以外の記録は一覧に出さない（以前は描画で落ちた）。親は JS のまま
- 移した先でもう一度壊して 31 中 31 を見つける
- 画面: 一時的な vite の画面で旧と新を8場面（カレンダー・calendarOnly・次の月・日を押す・一覧・棚卸・メモ・入庫で絞る）撮り、画素まで同じ
- 検証: `test:gate`（2,006）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・E2E（72 通過）。
  `test:ui` は 1,425 中 1 件落ちる（`swipeSurfaces.test.js` の `AxisAssignFocus.vue` の `.af-list`。取込のセッションから。担当外）
- 前の回の push（0.295.45）は、develop の画面を出す workflow が runner の apt（packages.microsoft.com が 403）で落ち、画面が出ていなかった。この push で出る
- 次: 分割の残りは useSession・StaffPage・JournalPage・useTasks・SessionListPage
