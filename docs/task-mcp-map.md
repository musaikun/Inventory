---
summary: 業務管理（やること・イベント・進行中・繰り返し・チェック表・お気に入り）の画面の操作と MCP の道具の対応表。画面の UI/UX を変えるときに MCP 側で何を直すかを引く
status: 現行
covers:
  - app/src/components/TaskAddSheet.vue
  - app/src/composables/useTaskSubmit.ts
  - app/src/composables/taskFormState.ts
  - app/src/components/TaskDetailPage.vue
  - app/src/components/TaskRow.vue
  - app/src/components/TaskSteps.vue
  - app/src/components/TaskMemo.vue
  - app/src/components/ProgressLog.vue
  - app/src/components/RoutineDetailPage.vue
  - app/src/components/TemplateDetailPage.vue
  - app/src/components/JournalPage.vue
  - app/src/components/ChecklistEditSheet.vue
  - app/src/components/WorkAdd.vue
  - app/src/composables/useNameHints.ts
  - app/src/composables/useTasks.ts
  - app/src/composables/useChecklists.ts
  - app/src/composables/useTemplates.ts
  - shared/taskRights.ts
  - worker/src/storeTaskRoutes.ts
  - worker/src/taskSave.ts
  - worker/src/taskStore.ts
  - worker/src/taskPatch.ts
  - worker/src/taskWrite.ts
  - worker/src/checklistHandler.ts
  - worker/src/templateHandler.ts
  - worker/src/mcpTaskTools.ts
  - worker/src/mcpChecklistTools.ts
  - worker/src/mcpTaskPlan.ts
  - worker/src/mcpTaskEdit.ts
  - worker/src/mcpTaskSchemas.ts
reviewed: 2027-01-01
---

# 業務管理の画面と MCP の対応表

User の言葉（2026-12-16）「現在業務管理でできることは 完了と削除意外をMCPで操作、登録可能にしてください」
「今後、このタスク登録周りのUIUXを大幅に変える予定で MCPにも影響が出ると思われる 変更の際にMCP側も何を変更したらよいか分かるように 記録をする状態にしたい」。

この表は、業務管理の画面でできることのうち、AI（MCP）にも渡しているものと渡していないものを並べる。
**業務管理の画面・保存の形を変えたら、同じタスクでこの表を引き、MCP の道具とテストも直す**（§3）。
MCP の入口の全体（鍵・許可・セキュリティ）は [mcp-server.md](mcp-server.md)。

## 1. 対応表（画面でできる → MCP の道具）

保存の経路は画面と MCP で同じにしてある。違うのは「誰が」（MCP は `ai_<鍵の ID>`・名前は「鍵の名前（AI）」）と、
受ける入力の形（画面の部品ではなく道具の引数）だけ。

### やること・イベント・進行中（tasks）

| 画面でできること | アプリの関数 | 保存（API・欄） | MCP の道具と引数 | 許可 |
|---|---|---|---|---|
| やることを足す（日付なし＝いつか・今日・先の日） | `useTasks.addTask` ← TaskAddSheet（`useTaskSubmit.ts`）・JournalPage | `POST /store/:code/tasks` 新規・`date`（'' はいつか）・`text`・`dueTime`・`endTime`・`note`・`visibility` | `add_task`（`text`・`date`・`dueTime`・`endTime`・`note`・`adminsOnly`） | tasks.add |
| 期間のあるやること（日付と終わる日。進行中ではない） | `addTask`（`deadline`） | 同上・`deadline`（`progress` は無い） | まだ無い（`add_task` の `deadline` は進行中になる） | 下の「2」で決める |
| 締め切りのあるやること（進行中） | `addTask`（`progress: 'doing'`・`deadline`） | 同上・`progress`・`deadline`（未定は null）・`date` は始める日 | `add_task`（`deadline`: 日付か `undecided`） | tasks.add |
| 子タスク（小さな手順）付きで足す | `addTask`（`steps`） | `steps`（`[{ id, text, done }]`） | `add_task`（`checklist`・いつか／進行中のとき） | tasks.add |
| その日1回のチェック表を足す | `useChecklists.saveChecklist` ← TaskAddSheet（`useTaskSubmit.ts`） | `POST /store/:code/checklists`・`repeat: 'none'`・`startDate`・`items`・`dueTimes` | `add_task`（`checklist`・今日／先の日のとき） | tasks.add |
| イベントを足す（過ぎた日も・数日にわたる） | `addTask`（`category: 'event'`） | `category: 'event'`・`deadline` に終わりの日 | `add_event`（`text`・`date`・`endDate`・`startTime`・`endTime`・`note`） | tasks.add |
| 担当を選ぶ（人・誰でも・全員・未定） | `setTaskAssign` ← TaskAddSheet（`useTaskSubmit.ts`）・TaskRow・JournalPage | `assign`・`assigneeId`・`assigneeName` | `add_task`・`add_event`・`update_task`（`assignee`・`assign`）／名前の一覧は `list_staff` | tasks.add（直すは tasks.edit） |
| 文面・日付・時刻・種類・管理者だけを直す | `editTask` ← TaskRow・TaskAddSheet（`useTaskSubmit.ts`）・JournalPage・DayMove（`moveDay`。日付だけ） | `changed` 付きの差分（`taskPatch.ts`）→ `taskWrite.ts` の規則 | `update_task`（`text`・`date`・`dueTime`／`startTime`・`endTime`・`category`・`adminsOnly`・イベントは `endDate`） | tasks.edit |
| 時刻の意味（までに・から） | `addTask`・`editTask`（`timeMode`）← QuickTime | `timeMode`（by・from・null。終わりがあれば from） | `add_task`・`update_task`（`timeMode`） | tasks.add／tasks.edit |
| 作業の開始・差し戻し・対応不要で終了・再対応・関係する予定（0066） | `useTaskAction` ← TaskFlow・TaskDetailPage・TaskDetailSheets（出し分けは `taskUndo.ts`）、`addTask`（`planId`）← PlanTasks | `assignmentAction`・`planId` | なし（本人の端末だけの操作）。`list_tasks` は対応不要の業務に `notNeeded: true` を付ける | — |
| 繰り返しのスキップ・終了日・スキップの許可（0067） | `markChecklistItem`（`EVERY`）← RoutineSkip、`setRoutineOption` ← RoutineEnd | `itemId: '*'`、`endDate`・`allowSkip` | なし（MCP の保存では前の値を残す） | — |
| 完了時に通知を受け取る | `addTask`・`editTask`（`notifyDone`）← TaskAddSheet・詳細の「設定」 | `notifyDone` | なし（MCP で足した業務の登録者は鍵で、通知の届く端末が無い） | — |
| 業務名の「金曜」「毎週月曜」から日付・繰り返しの候補を、「15時まで」から時刻の候補を出す | `findDateWord`・`findTimeWord` ← useNameHints（押すまで変えない） | 画面だけ | なし（AI は日付を自分で決めて渡す） | — |
| 登録と同時に添付する | `uploadTaskFiles` ← TaskFilePick | `POST /store/:code/tasks/:id/files` | なし（登録後の添付と同じ） | — |
| メモ（備考）を書く・直す | `setTaskNote` ← TaskMemo・TaskRow | `note` | `update_task`（`note`。null で外す） | tasks.edit |
| いつかの業務を進行中にする | なし（画面では、先に日付を決めてタスクにする。進行中は登録のときに選ぶ） | `progress: 'doing'`・`waitNote: null`・`date` は今日 | `update_task`（`progress: 'doing'`） | tasks.edit |
| 進み具合（進行中・待ち）・待っているもの・次に見る日・締め切り | `updateProgress` ← TaskDetailPage・TaskSteps | `progress`・`waitNote`（60字）・`date`・`deadline` | `update_task`（`progress`・`waitNote`・`date`・`deadline`） | tasks.edit |
| 子タスクを足す・名前を直す | `updateProgress`（`steps`）← TaskSteps | `steps` | `update_task`（`addSteps`・`renameSteps`。済みの印と ID は残す） | tasks.edit |
| 経過を書き足す | `addNote` ← ProgressLog・TaskMemo | `POST /store/:code/tasks/:id/notes` | `add_task_log`（`id`・`body`） | tasks.edit |
| 一覧を見る | `pullTasks` | `GET /store/:code/tasks` | `list_tasks`（`from`・`to`・`includeDone`。最後の経過は `lastLog`） | read |

### 繰り返し・チェック表（checklists）

| 画面でできること | アプリの関数 | 保存（API・欄） | MCP の道具と引数 | 許可 |
|---|---|---|---|---|
| 繰り返しを足す（毎日・曜日・月の日、時刻・項目・担当） | `saveChecklist` ← TaskAddSheet（`useTaskSubmit.ts`）・JournalPage | `POST /store/:code/checklists`・`repeat`・`repeatDays`（曜日 0〜6・日 1〜31 と L）・`dueTimes`・`items`・`assign` | `add_routine`（`name`・`repeat`・`weekdays`・`monthDays`・`times`・`items`・`startDate`・`assignee`） | tasks.add |
| 業務のリマインドを入れる・取り消す（自分の端末だけ） | `setReminder`（`useReminders.ts`）← TaskRemind | `GET/POST /store/:code/reminders` | なし（AI は端末を持たないので、本人の画面から） | — |
| 登録した業務を繰り返しにする | `makeRepeat`（`taskActions.ts`）← TaskQuick（長押しメニュー）・TaskDetailSheets。`saveChecklist` のあと元の業務を `removeTask` | `POST /store/:code/checklists` と `POST /store/:code/tasks` | なし（繰り返しを足す道具はある。元の業務は消せない） | — |
| 繰り返し・チェック表を直す（名前・繰り返し・時刻・項目を足す／名前を直す・始める日） | `saveChecklist`（`baseUpdatedAt` 付き） | 同上。繰り返しを変えたら `startDate` を今日に（先の日を渡せばその日） | `update_checklist`（`id`・`name`・`repeat`・`weekdays`・`monthDays`・`times`・`addItems`・`renameItems`・`startDate`・`assignee`） | tasks.edit |
| 未実施を持ち越す | `saveChecklist`（`carryOver`）← TaskAddSheet | `carryOver`（返事は `carryFrom`） | `add_routine`・`update_checklist`（`carryOver`） | tasks.add／tasks.edit |
| 繰り返しを1日だけ直す | `saveChecklistOnce` ← RoutineScope・TaskAddSheet | `POST /store/:code/checklists`（`onlyDate`・`onceId`） | なし（`update_checklist` はこれから全部を直す） | — |
| 繰り返しを先の日から変える | `saveChecklistFrom` ← RoutineScope・TaskAddSheet | `POST /store/:code/checklists`（`fromDate`・`nextId`） | なし（`update_checklist` はこれから全部を直す） | — |
| 店の休業日を変える（管理者） | `saveClosedDays` ← StoreClosed | `POST /store/:code/checklists/closed` | なし | — |
| 一時停止・再開する | `setChecklistPaused` ← RoutineDetailSheets | `paused` | `update_checklist`（`paused`。その日1回のものは不可） | tasks.edit |
| 一覧を見る | `useChecklists` の読み込み | `GET /store/:code/checklists` | `list_checklists`（`includePast`） | read |

### お気に入り（ひな形・templates）

| 画面でできること | アプリの関数 | 保存（API・欄） | MCP の道具と引数 | 許可 |
|---|---|---|---|---|
| お気に入りに足す（やること・チェック表・繰り返し・進行中・いつか） | `addTaskFav`・`addRoutineFav`（`workLinks.ts`）← TaskDetailSheets・RoutineDetailSheets／`saveChecklistTemplate` ← ChecklistEditSheet・WorkItemsPick（書いたサブタスクを登録するとき） | `POST /store/:code/templates`・`kind`・`name`・`data`（`items`・`dueTime`・`dueTimes`・`repeat`・`repeatDays`・`assign`・`note`） | `save_template`（`id` なし） | tasks.add |
| お気に入りを直す | `saveChecklistTemplate` | 同上（`updatedAt` はサーバーの時刻） | `save_template`（`id` あり。項目は足す・名前を直すだけ） | tasks.edit |
| 一覧を見る | `useTemplates` の読み込み | `GET /store/:code/templates` | `list_templates` | read |

## 2. MCP に渡していないもの（User 2026-12-16「完了と削除以外」）

| 画面でできること | アプリの関数 | 渡さない理由 |
|---|---|---|
| 済みにする・済みを取り消す・「全員」の印 | `toggleTask`・`undoDone`・`/tasks/:id/mark` | 完了は除く（User 2026-12-16） |
| やること・繰り返し・お気に入りを消す・戻す | `removeTask`・`restoreTask`・`removeChecklist`・`removeTemplate` | 削除は除く（同上） |
| チェック表のその日の✓ | `markChecklistItem`（`/checklists/:id/runs/:date/mark`） | 完了の印（同上） |
| 子タスク・チェック項目を外す | `updateProgress`（`steps`）・`saveChecklist`（`items`） | 消すのと同じ扱い。MCP は足す・名前を直すだけ |
| 済んだ・消した・管理者だけ・自動（`auto_`・`kind`）のやることを直す | — | 済み・削除に触れる。管理者だけのものは AI には無いものとして扱う（`mcpTaskTools.ts` の `_editable`） |
| その日のメモ（日報の欄） | 端末の localStorage だけ | サーバーに無い（店で共有していない） |
| 複数人の「全員完了」（足す・自分の分を完了・引き継ぎ・取り下げ・繰り返し） | `useGroupTasks` ← GroupTasks・GroupRules | まだ渡していない（要るかは User が決める）。`list_tasks` にも出ない。担当の `assign: "all"`（全員がそれぞれ）とは別のもの |
| 自分のみ（非公開）の業務 | `usePersonalTasks` ← PersonalTasks | 本人だけのもの。AI にも出さない |
| お知らせを出す | NoticeSheet | まだ渡していない（要るかは User が決める） |
| 発注の予定 | 発注の設定 | 業務管理ではない |

## 3. 画面を変えるときに MCP 側で直すところ（手順）

1. **保存の欄を足す・変える・外す**（例: やることに新しい欄、種類の名前の変更）
   - `worker/src/mcpTaskPlan.ts`（足す）と `worker/src/mcpTaskEdit.ts`（直す）の組み立てに足す。
   - `worker/src/mcpTaskSchemas.ts` の引数の説明（AI が読む）を同じ言葉にする。
   - `worker/src/mcpTaskTools.ts` の `taskView`（AI に見せる形）・`worker/src/mcpChecklistTools.ts` の `_checklistView` に足す。
2. **種類の決め方を変える**（例: 「締め切りがあれば進行中」をやめる、チェック表と子タスクの分け方）
   - `mcpTaskPlan.ts` の `planTask`（`_when`・`_dayChecklist`）が画面の `taskFormState.ts`（種類ごとの中身。種類は人が先に選ぶ）と `useTaskSubmit.ts`（送り方）と同じ決め方をしている。どれも同じ commit で直す。
3. **直せる人・直せないものを変える**（`shared/taskRights.ts`・`worker/src/taskWrite.ts`）
   - MCP は `taskWriteCheck` を `who = { id: ai_<鍵>, admin: true, ctx: null }` で通している。規則を変えると AI にも効く。
     AI だけ別にするなら `mcpTaskTools.ts` の `_editable` に足す。
4. **新しい操作を足す**（例: 並べ替え、別の種類の記録）
   - 完了・削除に当たらなければ、道具を足すか今の道具に引数を足す。許可は足すなら `tasks.add`、直すなら `tasks.edit`。
   - この表（§1）に1行足し、[mcp-server.md](mcp-server.md) の道具の表にも足す。
5. **API の経路・形を変える**（`storeTaskRoutes.ts`・`checklistHandler.ts`・`templateHandler.ts`）
   - MCP は経路を HTTP で呼ばず、同じ関数（`mergeTaskPatch`・`taskWriteCheck`・`handleTaskUpsert`・`handleChecklistUpsert`・`handleTemplateUpsert`・`notifyTaskSaved`）を直に呼ぶ。
     関数の引数や返事の形を変えたら、`mcpTaskTools.ts`・`mcpChecklistTools.ts` の呼ぶところも直す（型の検査で止まる）。
6. **確かめる**: `cd worker && npx vitest run test/mcpTasks.sqlite.test.js test/mcp.sqlite.test.js`。
   テストは実の SQLite と実の Worker の経路で、AI が足した・直したものを画面の API（`GET /store/:code/tasks` など）で読み戻している。
   保存の形を変えたら、ここが先に落ちる。
7. 変えた後、ChatGPT・Claude などつないでいる AI は道具の一覧を覚えているので、引数を変えたら AI のアプリ側で一覧の「更新」が要る（[mcp-server.md](mcp-server.md) §9）。
