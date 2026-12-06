# 2026-12-06 — ホームの本日の状況を全件カードに・業務は作った人とオーナーだけが直す（D-070）

- version: 0.273.0（minor）
- User 依頼（UI のまとめ）:
  - 業務の追加画面: 高さ固定、メモは改行できる欄。見るときは畳む／全部見る
  - 登録した業務は誰でも直せないように（メモ・日付も・入口ごと隠す）。メモは追記できる。登録者を出す
  - ホーム: 「一覧 ›」「カレンダー ›」・新着をやめる。各業務に「新」（開くと消える）。過ぎたタスクの欄。
    「他 n件」をやめて全部出し、中でスクロール。1件ずつカード、押すと詳細の画面（全画面）。＋とカレンダーのボタンをホームに
  - 品目: 検索キーでキーボードを畳む。棚卸の表の「編集」は登録内容を直す画面に
  - はじめにやること（品目を用意する・導線を決める）は直せず、済みにするだけ
- User の選択: 直せるのは作った人（とオーナー）／メモは下に足していく／「新」は端末ごと／過ぎたタスク＝期限を過ぎて未完了

## 変更

- 権限 `shared/taskRights.js`: `canEdit`・`canRemove` = 作った人（作る権限あり）とオーナー。`isAutoTask`（`auto_`・pantops）は直す・消す不可。
  Worker `taskWrite.js`: `me.owner`、auto の自動更新は管理者の端末だけ通す、メモの本文はオーナーと作った人だけ
- 画面:
  - `TaskDetailPage.vue`（新）: やること・イベント・進行中の詳細（登録者・登録日時・メモ・追記・子タスク・コピー・お気に入り・変更履歴・消す）。
    業務の中（`JournalPage`）とホーム（`SessionListPage`）の両方から開く。直すは中の「直す」から
  - `TaskMemo.vue`: 4行で畳む＋全部見る、追記（`task_notes`）を下に並べる
  - `TaskAddSheet.vue`: 高さ固定、メモは textarea
  - `HomeTop.vue`: 欄ごとのカード、過ぎたタスク、「新」（`isNewTask`・`markTaskSeen`・`_tasks_seen_ids_v1`）、＋とカレンダーのボタン。
    `SessionListPage.vue`: カード → 詳細／進行中シート／チェックの画面。再読み込みで詳細を開き直す（`task:` の restorer）
  - `App.vue`: 棚卸の表の「編集」→ `ItemFormModal mode="edit"`（名前を変えたら打った数を新しい名前へ移す）。検索キーで blur
  - `ItemSearchBar.vue`・`StockPage.vue`: Enter でキーボードを畳む
- docs: spec（ホーム・F-15）、api-design（tasks の権限）、decisions D-070
- origin/develop（v0.272.10〜17・taskRights の shared/ 移動）をマージ

## 検証

- `cd app && npm run lint` OK・`npx vitest run` 269 files / 2352 passed・`npm run build` OK
- `cd worker && npx vitest run` 75 files / 877 passed
- `node scripts/check-docs-links.mjs` OK・`node scripts/check-api-contract.mjs` OK
- E2E `cd e2e && npx playwright test --trace off`: 63 passed・1 failed（item-edit の名前変更が旧の入力欄を見ていた）→ 直して `tests/item-edit.spec.js` 2 passed

## 残件

- 「導線を決める」に以前あった「順番を決めませんか？」の動きは、コード・履歴から見つからなかった。User に確認する
- 業務の中の一覧（カレンダーの日を押した先）は残した（ホームからは通らない）
