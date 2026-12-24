# 2026-12-24 — 毎晩の画面のテストの揺れを直す

- version: 0.297.0 → **0.297.1**（テストと docs だけ）
- task: なし（REF-001 を閉じたときに残したもの）

User: 「揺れを直す」
- ui-nightly が 12-22 から毎晩赤。落ちたテストは日によって違った（`AxisAssignFocus.more` のタップ順・`ImportMapper.more` の列指定・`InventoryTable.cells` の削除の確認）
- 原因: Vue は先に別の handler が見た event を、後の handler を付けたのと同じミリ秒なら無視する（`@vue/runtime-dom` の `invoker.attached`）。
  テストは描き直した直後に押すので、速い回だけ押したことが消えたり `.stop` が効かず親へ届いたりした
- 直した: `app/src/test-stubs/clickClock.js` を setupFiles に足し、click の前に時計が1ミリ秒進むまで待つ。偽の時計で止まっているときは、読み込んだときに持っておいた本物の `process.hrtime` で3ミリ秒まで
  （最初は `process.hrtime` をその場で読んでいて、偽の時計がそれも止めるので `test:ui` が止まらなくなった。持っておく形に直した）
- 確かめた: 3ファイルを8本並べて回すと、直す前は16回で押した操作が消えるのが3件、直した後は24回で0件。残ったのは強すぎる負荷で最初のテストの読み込みが5秒を超えたものだけ（CI では出ていない）
- `swipeSurfaces` の1件（`.af-list` が見つからない）は分割の途中の1晩だけで、今は通る。`SessionListPage.parts` の毎回の失敗は UX-001 の 7dc3d35e で直っていた
- 検証: `test:ui`（1,515・93秒）・`test:gate`（2,045）・check-structure・check-rules・check-docs-links。lessons に1行・testing.md の書き方に1項
