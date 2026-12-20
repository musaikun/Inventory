# 2026-12-20 — REF-001 App 30回目: TaskAddSheet を分ける

- version: 0.295.37 → **0.295.38**
- task: REF-001

User: 「はい」（分割を先に片付ける。TaskAddSheet から）
- テスト: `components/TaskAddSheet.parts.test.js`（20件）。予定ボードのマス（時刻・担当）・担当と見せる人・毎月の日と毎週の曜日・定期の時刻・1回の時刻の終わり・
  項目の足し消し・「なし」・チェック表の編集へ預ける中身と戻したとき・同じやることの確かめ・名前が空・日付なし・締め切りの選べる日・過去の日・お休み／消すの失敗。
  既存の `TaskAddSheet.test.js` と合わせ、わざと壊すと 40 中 40 で落ちる
- 分割: `TaskAddSheet.vue` 639 → 394（TS にした後 403。大きなファイルの記録から外れた）。中身と開いたときの値 `taskFormState.ts`・月のカレンダー `useTaskCalendar.ts`・
  繰り返しと定期の時刻 `useTaskRepeat.ts`・追加と保存・消す・お休み `useTaskSubmit.ts`（どれも `composables/`）。テンプレートと CSS は変えない
- JSDoc（別の commit）: `addTask`・`findSameTask`（useTasks.js の行数は変えない）、`staffNames`・テンプレートの一覧・`useListDragReorder` の引数
  （JSDoc が定数を挟んで関数から離れていて効いていなかった）
- 型: 本体を `lang="ts"` にした（別の commit）。親の HomeWorkSheets は子の画面から受けた値を `Record<string, unknown>` のまま渡すので、
  受け取る中身は `taskFormInput.ts` で型に絞る（テスト `taskFormInput.test.js`）
- 画面: 一時的な vite の画面で旧と新を17場面（最初・マスから・お気に入り・定期／やること／イベントを直す・預けた中身・イベント・日付と締め切りのカレンダー・時刻・毎月・定期の時刻・担当・チェック表・見せる人・項目）撮り、分割後も TS 化後も画素まで同じ
- 検証: `test:gate`（1,995）・`test:ui`（1,376）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・E2E（72 通過）
- 次: 分割の残りは useHistory・InventoryTable・HistoryCalendar・useSession・StaffPage・JournalPage・useTasks・SessionListPage
