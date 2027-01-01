---
summary: 事故・ハマりどころと、そこから得た決まり（1件1行。セッション記録を消す前にここへ移す）
status: 記録
---

# 学び

起きたこと・原因・決まりを1件1行で残す（DOC-006）。セッション記録や tasks を消す前に、残すべき学びをここへ移す。
決まりが文書・コード・CI に入ったら、その場所を「どこへ」に書く。新しいものを上に足す。

| 日付 | 起きたこと | 原因 | 決まり・どこへ |
|---|---|---|---|
| 2026-12-31 | 棚卸で入力が黙って消える・端末ごとに数が違う手順が10件あった（圏外で直して再読み込み・電波切れに気づく前の入力・続けて20件超え・競合の知らせなど） | 送ったら届いたとみなしていた。人が考えた手順のテストには出ない順番だった | 相手の返事・答えが来るまで端末に残して送り直し、同じ物は2回当てない → `sync-spec.md`「在庫の変更の送り直し」「競合の知らせ直し」。順番の不具合はでたらめ操作で探す → `standards/testing.md` |
| 2026-12-31 | 同じ棚卸を2つのタブで開くと、送る前に閉じたタブの入力が消えた | タブどうしが同じ localStorage を丸ごと書き、後から書いた方が相手の分を消していた | 複数のタブが書く控えは、書く前に相手の分を重ねる → `sync-spec.md`「同じブラウザの2つのタブ」・E2E `two-tabs` |
| 2026-12-24 | 毎晩の画面のテスト（ui-nightly）が、日によって違うテストで落ちた（振り分けのタップ順・取込の列指定・表の削除の確認など。手元では通る） | Vue は「その handler を付けたのと同じミリ秒に起きた event」を、先に別の handler が見た後なら無視する。テストは描き直した直後に押すので、速い回だけ押したことが消えたり `.stop` が効かず親へ届いたりした。各テストの待ち（`fresh`・`wait(5)`）は一部だけ塞いでいた | テストで押す click は、押す前に時計を1ミリ秒進める（全部のテストに当てる）→ `app/src/test-stubs/clickClock.js`・`testing.md` |
| 2026-12-21 | バーコードの読み取りで、読めたとき・閉じたときにカメラが止まっていなかった（画面を TS にして型で見つけた） | `@zxing/browser` の読み取り器に無い `reset()` を JS から呼び、`TypeError` で止める処理が落ちていた | 外のライブラリの止め方は型（`.d.ts`）で確かめる。`decodeFromConstraints` が返す controls で止める → `BarcodeScanner.vue`・`BarcodeScanner.stop.test.js` |
| 2026-12-21 | develop の画面を出す workflow がブラウザを入れる step で2回落ち、画面が出なかった | runner の apt の取得元 packages.microsoft.com が 403 を返し、`apt-get update` ごと失敗した | ブラウザを入れる前に Microsoft の取得元を外す step → `ci.yml`・`develop-preview.yml`・`ui-nightly.yml`・`quality-weekly.yml` |
| 2026-12-21 | 手元の `npm update` が app で `Cannot read properties of null (reading 'edgesOut')` で落ち、worker では `npm ci` の通らない lockfile を作った | 手元の npm 10（Node 22）の arborist が peer の解決を誤る | lockfile を作り直すときは `npx -y npm@11`（CI の Node 24 と同じ）で行い、npm 10・11 の両方で `npm ci` が通るのを見る |
| 2026-12-20 | SyncModal を分けたら、受け付け中の点の脈が止まった（撮り比べで見つけ、出す前に直した） | scoped の `@keyframes` は部品ごとに名前が変わる。`animation: pulse` を子へ移し、`@keyframes pulse` を親に残した | 部品を分けるときは、`animation` を移す部品に `@keyframes` も置く。全部品を調べ、ほかに起きている所は無かった |
| 2026-12-20 | 過去データの列指定で、保存した読み方が当たると画面が白くなった（86c757c から） | `<script setup>` で `const recipe` を宣言する前に、それを使う `tryRecipe()` を呼んでいた（当たったときだけ通る道で、テストが無かった） | 宣言のあとで呼ぶ（155e16f）。`<script setup>` の中で関数を先に呼ぶときは、関数が触る `ref` が上で宣言済みか見る。lint は関数の中までは見ない |
| 2026-12-14 | 品目リストの単位・分類が数の古いデータで、統合・破棄の戻し・分類の候補が `.trim()`・`localeCompare` で落ちていた | 読み込みが表の中の値を確かめずに入れ、使う側は文字だと思っていた（JS で型が無かった） | 品目リストの表の値は `unknown`（`configTypes.ts`・User 案 A で値は捨てない）。使うときに `String()`・`Number()` にする |
| 2026-12-14 | 品目名・ID が `constructor`・`__proto__` だと品目の ID が付かず、操作ログの保存・発注と入出庫の一覧が 500、在庫の重ね合わせで品目が消える、チェック表の✓が残らない、ルームの在庫・発注・備考・印が消える（BUG-001〜008） | 名前をキーにした `{}` の表で `map[name]` が Object の項目に当たる | 外から来る名前をキーにする表は `Map` で組むか `Object.hasOwn` で確かめる。品目リストの他の表（単価・単位など）は同じ形のまま（品目名が英語の Object の項目名のときだけ起きる） |
| 2026-12-13 | develop に `app/node_modules`・`worker/node_modules` のシンボリックリンクが入った（155a94e） | 一時的な git worktree に依存をシンボリックリンクで置いたまま `git add -A` した。`.gitignore` の `node_modules/` はディレクトリだけを外し、リンクは外さない | `.gitignore` に `node_modules`（/ なし）を足した。一時的な作業ツリーでは `git add -A` を使わず、足すファイルを名前で指す |
| 2026-12-11 | axe の critical・serious が19件（読み上げの名前と見える文字の食い違い・薄い灰色の文字） | aria-label に見える文字を含めていなかった／補足の灰色 `#7d969c` が白地で 3:1 未満 | 名前は見える文字から作り、足す説明は `.vh`（見せない文字）で渡す。灰色の文字は `#587076` 以上の濃さ → 週1の axe（UX-01） |
| 2026-12-11 | 芯の E2E（ゲストに単価が届かない）が、たまたまその1秒だけ落ちて画面の deploy を止めた | 応答の JSON 全体に `'120'` が無いことを見ていて、時刻のミリ秒 `1796958120131` に一致した | 「含まない」を確かめる値は時刻や ID に出ない形（小数）にし、欄の名前でも確かめる → `e2e/tests/core/room-protocol.spec.js` |
| 2026-12-10 | 品質の測定の基準を4回見直したのに、試しに測った1回目で「リポジトリが private」と分かり、ゲート3つと費用の前提が崩れていた | 基準を机の上だけで詰め、前提（リポジトリの公開）を測っていなかった | 基準の前提を `assumptions` に書き、日次の採点で確かめる。見直しを重ねるより先に1回測る → `quality/rubric.json`・`health-assessment.md` |
| 2026-12-10 | 本番のエラーの文面を毎日 issue に書く仕組みを作りかけた（push 前に気づいた） | リポジトリが公開なのを確かめていなかった。issue・job summary・Actions の log は誰でも読める | 運用の情報を GitHub に書く前に公開範囲を確かめる。issue には件数だけ、中身は鍵付きで手元で読む → `docs/ci-cd.md`「運用の報告」 |
| 2026-12-10 | 同期ルームの操作履歴の上限を 5,000 に変えて（2026-08-26）から3か月半、ポリシー 1,000・api-design 500・data-safety 200 のままだった | `covers` は「古いかも」までで、書いた値の違いは拾えない | 数のすぐ後に定数の名前を書き、`check-docs-links.mjs` が `constants.js` と照らす → AGENTS.md「文書の同期」 |
| 2026-12-10 | 文書の見直しを3回しても、止まった「進行中」・本番済みの「更新待ち」・完了済みの作業記録・ずれた行番号が残った | 鮮度の検査が `covers` を持つ文書だけで、タスクの状態は人が読むしかなかった | `status.mjs` と CI の警告に4つの検査を足した → `docs/ci-cd.md` |
| 2026-12-10 | 「消しても git の履歴で読める」はずが、クラウドのセッションでは古い履歴が見えなかった | クラウドは浅い clone（直近約70件） | 古い履歴は `git fetch --unshallow origin` してから探す → AGENTS.md 段階3 |
| 2026-12-10 | 主要な仕様書が 2026-10-02 照合のまま、コードは 60日以上先へ | 文書の同期（D-028）が agent の心がけだけだった | 先頭プロパティ `covers`・`reviewed` と `scripts/status.mjs` の古い候補、CI の警告 → AGENTS.md |
| 2026-12-08 | Obsidian（Remotely Save）の Check が 403 | 端末用トークンをバケットの読み取りだけに絞っている。同期は通る | Check の 403 は無視・Path-Style・Pull Only → `ci-cd.md`「docs を Obsidian へ」 |
| 2026-12-08 | Obsidian の右下に Failed to sync が出続けた | 双方向のまま、読み取り専用の鍵で送ろうとした | Sync Direction は Incremental Pull Only → `ci-cd.md` |
| 2026-12-08 | E2E のブラウザを入れる step が 20分止まった | apt の取得元が遅い（23kB/s） | その step を分けて 8分で打ち切る → `develop-preview.yml` |
| 2026-12-05 | 本番の画面と Worker の版がずれ、本番の機能が壊れた | 不安定なテストが画面の deploy を止め、Worker だけ先に出た | 関門は芯のテストと画面の最小確認だけ・経路の突き合わせ → D-069・`standards/testing.md` |
| 2026-12-03〜05 | 同じテストが 15回落ちても放置された | 追加した最初の回から CI で timeout に掛かる作り（数 MB を実際に作る） | 不安定なテストは見つけたら即タスクにする → `standards/testing.md` |
| 2026-11-29 | 守っているつもりのテストが、壊しても通っていた（`/audit` を空にしても通る など） | 何を守っているかを、コードを壊して確かめていなかった | 新しい芯のテストは、守る約束を一度壊して落ちることを見る → `standards/testing.md` |
| 2026-11-28 | 別の端末の入出庫が、ログインし直すまで在庫の数に入らなかった | 入出庫をサーバーから読むのがログイン直後と一部の画面だけ | 起動時と在庫タブを開くたびに読み直す（`App.vue`）。E2E `staff-two-devices` |
| 2026-11-27 | 競合カードの名前の取り違え・ホストの解決がゲストに届かない | `fromName` に相手の名前を入れていた。3秒の同時入力の窓に解決の値も入れていた | ゲスト自身の名前を送る・ロック中の品目に届いた値は解決として当てる（`useSync.js`）。E2E `host-reconnect-conflict` |
| 2026-11-25 | 再接続に1回失敗すると、オフライン中に入れた数が黙って消えた | `onclose` が切断時刻を「今」へ上書きしていた | 最初に切れた時刻を joined まで保つ（`useSync.js`）。Chromium の `setOffline` は張ってある WebSocket を切らないので、E2E は `controllableRoomSocket` で本当に閉じる |
| 2026-09-19 | 同じ commit で無料版は通り Pro だけ落ちる（run #97〜#105） | `VITE_SYNC_WORKER_URL` を一方は job 全体の env、他方は build step だけに置き、test の通る経路が違った | test に効く環境変数を job 全体の env に置かない → `ci-cd.md` |
| 2026-09-18 | Pro Review の画面が `Failed to fetch` | Worker の script が消え、Cloudflare の 404 が返っていた | 公開 Worker を外から定期的に叩く → `health-check.yml` |
| 2026-08-28 | 本番の画面が `Failed to fetch` | `ALLOWED_ORIGIN` と実際の host 名の食い違い（CORS） | 同上。CORS は fail-closed のまま、origin を変えたら probe する → `health-check.yml`・`security-review.md` |
