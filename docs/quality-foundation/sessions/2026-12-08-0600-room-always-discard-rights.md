# 2026-12-08 店のセッションはいつもルーム・破棄の権限と導線・メニュー並べ替えをやめる

## User の依頼
- 並べ替えはやめる（メニューのアイコンの並べ替え・0.277.0 で入れたもの）
- 破棄できるのは、始めた人と管理者以上だけ
- 🏠 は押したらそのまま中断。破棄は別のボタンで、確認を挟む
- ルームを作らずスタッフだけで棚卸すると、同期されない・履歴が本人だけ・片方が完了しても閉じない・完了後も入力できる。
  ルームを作ったときと同じに

## 原因
- 「招待して始める」を選んだときだけルームを作っていた。再開もライブなルームが無ければ手元だけで続けていた

## 変更
- メニューの並べ替え（`menuOrder.js`・HomeTop の並べ替え UI）を戻した
- Worker: `DELETE /sessions/:id` はスタッフの管理者以外は `started_by_id` が本人のときだけ（403 `discard_forbidden`）。`GET/POST /sessions` が `startedById` を返す
- App: `sessionRights.js`（`canDiscardSession`）。ヘッダーのごみ箱 → 確認 → ホームで確認を出し直さず破棄（`pendingDiscardConfirmed`）。
  🏠 の選択シートと「ホームに戻りますか？」をやめた。ホームの「破棄」も同じ権限で出し分け
- App: `_autoRoom`（開始時・再開でライブなルームが無いとき）。自分だけの間は「ひとり」の見た目（`soloRoom`）。
  ほかの店の端末の完了で `_closeCompletedByOther`（完了を送らずにホームへ）
- docs: spec・api-design・sync-spec・decisions（D-071）

## 検証
- app: eslint / vitest 全件 / build
- worker: eslint / npm test
- e2e: 全件（新しく `staff-auto-room.spec.js`、core の records に破棄の権限）
- docs-links

## 残件
- 本番 Worker の apply（手動ボタン）までは、サーバー側の破棄の権限は効かない（画面では出し分け済み）
