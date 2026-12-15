# 端末の戻るが一回分しか戻らない（v0.270.2）

- User 報告: 品目・在庫 → 品目 で戻るとアプリが閉じる。業務で戻ると一覧 → カレンダーに移るだけで、次の戻るでアプリが閉じる。どの画面も最後はホームへ
- 原因（推定・実機未確認）:
  1. 戻るの受け皿を popstate の中（利用者の操作なし）で積み直していた。Android の Chrome は操作なしの pushState の手前の項目を「戻るで読み飛ばす」ため、続けて戻ると2回目でアプリを離れる。閉じる順の論理（`_closeTopLayer`）は正しく、Playwright では再現しない
  2. 業務の一覧｜カレンダーは横の scroll-snap の帯。端からの戻るのジェスチャの初動が帯に入り、隣の面へ移っていたとみる
- 変更:
  - `App.vue`: 受け皿に深さ `d` を持たせ、pointerup・click・keydown（操作として認められるイベント）の中で8枚まで積み足す。popstate では使い切ったときだけ1枚積む。終了は `history.go(-d)` → `history.back()`
  - `utils/edgeSwipe.js`（新）: 端24pxから始まった指の間だけ帯の `overflow-x` を止める。JournalPage・HistoryHub・HomeTop・HideManagePage の帯に付けた
  - docs: spec ホーム/画面の行、D-066/067 の 2026-12-05 追記
- 検証: app vitest 269 files / 2417 passed（App.pageBack に「タップで8枚・続く戻るでは積まない」を追加、push回数を見ていた assert を「受け皿の上にいる」へ）、build OK、docs検査 OK、E2E 58 passed（新 `back-button.spec.js`: 品目 → 品目・在庫 → ホーム → 終了確認、業務 → ホーム → 終了確認）
- 残件: 実機（Android・PWA）での確認。直っていなければ、戻るが押された時の history.state の深さを確かめる
