# 2026-12-08 — 一覧のルームの状態を常時接続に寄せる（毎分の取得をやめる）

- version: 0.284.1（patch）
- User 依頼: 「毎分の取得を常時接続に寄せて」（Cloudflare の無料枠で何店まで持つかの見積もりから。費用の大半が一覧の毎分の /status だった）

## 変更

- `useSessionLauncher.js`: 常時接続（StoreFeed）がつながっている間は `rooms` の知らせと再接続（hello）のときだけ読み直す。
  60秒の見回りをやめ、残り時間の時計（`now`）だけ端末の中で進める。つながらないときは従来どおり5秒
- 画面が見えない間は取得を止め、戻ったら1回読む（前は裏でも5秒ごとに取りに行っていた）
- `sync-spec.md` の該当行を更新。テストを1件追加（`useSessionLauncher.test.js`）

## 検証

- app: lint、`npm run test:gate`（172 files / 1540 passed）、SessionListPage の画面テスト（27 passed）、`npm run build`

## 残件

- スタッフの画面（`StaffPage.vue`）は開いている間10秒ごとに一覧と在席を取る。常時接続に寄せられるが未着手
