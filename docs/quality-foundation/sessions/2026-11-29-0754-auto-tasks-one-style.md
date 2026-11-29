# 2026-11-29 07:54 本日の状況を1種類に・はじめにやることを自動で登録（v0.234.0）

## User の依頼
- 本日の状況の表示は1種類でよい（3段との切り替えをやめる）
- 品目の取り込み・導線の設定など、はじめにやることをタスクとして自動で登録したい
- 品目を新しくしたとき導線に無い品目があればタスクにする。ユーザーが消したら、導線に入っていない品目があっても出さない

## 変更
- `HomeTop.vue`: 3段（A）のテンプレート・切り替えボタン・CSS・`homeTodayStyle` を削除。1件1行だけ。測り直しからイベントの件数を外した（札なので高さが変わらない）
- `services/autoTasks.js`（新・純粋関数）: `planAutoTasks` が 追加／直す／済み を決める
  - `auto_<店舗コード>_items` 品目を用意する（品目が無い）、`_route` 棚卸の導線を決める（導線が無い）、`_unrouted[_<stamp>]` 導線に入っていない品目 n件
  - 条件が解ければ済み（unrouted は文面を「全部入りました」に）。開いている間は文面の数と日付（今日）を直す
  - unrouted は、済んだときの文面の数より増えたら新しい id で登録し直す（済んだ人の名前はサーバーが書き換えるので目印にしない）
  - 同じ種類に消した行があれば、二度と作らない
- `useTasks.js`: `addTask` の組み立てを `_build` に分け、`addAutoTask`（決まった id・管理者だけに見せる・作った人 pantops）・`patchAutoTask`・`completeAutoTask` を追加
- `composables/useAutoTasks.js`（新）: HomeTop がサーバーの一覧を取り込めたあと（`pullTasks()` が true）に、管理者の端末だけで実行。品目・導線の数が変わるたびに再実行
- Worker `handleTasksGet`: `auto_` で始まる消した行は期間（120日）に関係なく返す（どの端末でも作り直さないため）。**本番 Worker への反映は Production Backend の実行が必要**（未反映でも、120日以内は従来どおり消した行が届く）
- docs: `spec.md` のホームの行

## 検証
- `cd app && npm run build` 成功
- `cd app && npx vitest run` 全件成功（`services/autoTasks.test.js` 5件・`SessionListPage.home.test.js` に自動登録の結合テスト）
- `cd worker && npm test` 782件成功、`node scripts/check-docs-links.mjs` OK、`cd e2e && npm run test:core` 9件成功
- 追加した SQL（`id LIKE 'auto!_%' ESCAPE '!'`）は node:sqlite で消した auto_ 行だけを拾うことを確認

## 残件
- Worker の変更は本番未反映（User が Production Backend を押す）
