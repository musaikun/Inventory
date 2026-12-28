# 業務のリマインドを足す

- version: 0.316.0
- task: UX-001

- 長押しメニューと詳細から、自分の端末へ選んだ日時に通知する。内容は [UX-01](../../ux/screens/UX-01-home.md) の「リマインド」
- 「引き受ける」は長押しメニューと詳細のまま（User 確認済み）
- サーバー: 表 `task_reminders`（0070）、`GET/POST /store/:code/reminders`、毎分の cron を1本追加。毎時の定期処理は変えていない
- 残り: 本番の D1・Worker の反映（User の preflight → apply）。それまで画面にボタンは出ない。反映後に実機で届くことを確かめる
