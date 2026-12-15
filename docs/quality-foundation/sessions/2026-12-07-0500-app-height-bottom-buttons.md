# 2026-12-07 — アプリを開くと下のボタンが見切れる

- version: 0.275.2（patch・0.275.1 は別のセッションが先に使った）
- User 報告: アプリを開くと、ホームの右下の＋とカレンダーのボタンが下のナビゲーションバーに隠れることがよくある（Android・スクショあり）

## 原因（見立て）

- 全画面の枠の高さを `100dvh` で決めている。Android のホーム画面から開いた直後は、ナビゲーションバーの分を含んだ高さで決まり、
  そのまま直らないことがある。そのぶん枠が画面より長くなり、下に置いたボタンがバーの下に入る。実機では再現を確かめられていない

## 変更

- `utils/appHeight.js`（新）: `innerHeight` を測って `--app-h` に入れる。開いた直後・0.12/0.5/1.5/3 秒後・大きさが変わったとき・前に戻ったときに測り直す
  （キーボードで縮む `visualViewport` は使わない）。`main.js` で入れる
- 枠の高さを `var(--app-h, 100dvh)` に: `SessionListPage.vue`（ホーム）・`style.css`（棚卸の画面）・`GuestResultView.vue`・`HistoryCalendarPage.vue`・`SessionDetailPage.vue`
- `utils/appHeight.test.js`（新）

## 検証

- `cd app && npx eslint .` OK・`npx vitest run` 2354 passed・`npm run build` OK・docs検査 OK・E2E 全件 64 passed

## 残件

- 実機で直ったかは User に見てもらう。まだ出るなら、開いた直後の `innerHeight` と画面の高さを実機で測る
