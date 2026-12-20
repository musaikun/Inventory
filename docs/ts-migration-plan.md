---
summary: 完了した TS-001 の記録（2026-12-14 閉じた）。TypeScript への段階的な移行・App.vue の分割・通ったところのリファクタリング・再発を防ぐ決まりの計画（D-073 で採用。§16 の未決は各 agent が詰める）（TS-001）
status: 記録
---

# TypeScript 移行と App.vue 分割の要件（TS-001）

外部の指摘は2つ。「型が無い」「App.vue が 4,901 行ある」。User は TypeScript を使いたい。
AGENTS.md の「型なし（TypeScript は不使用）」を変える判断になる。
あわせて、移行と分割で目を通すファイルは**通ったところだけ**リファクタリングし（§9）、
同じ作りに戻らないための決まりを作る（§10）。

§15 の問いは User が全部推しのとおりに決めた（2026-12-12・[D-073](quality-foundation/decisions/D-073.md)）。
コードの形の決まり（§9・§10）は [`standards/code-structure.md`](standards/code-structure.md) に置き、関数の大きさは CODE-02 で数え始めた。
段階0a（検査の `.ts` 対応）は済んだ（2026-12-12・§6）。

## 0. この文書の使い方（各 agent へ）

- まとめ役は **Claude Code**（この原本を直すのはまとめ役。§16-4 で User の確認待ち）
- 提案は別ファイル（`ts-migration-plan-<名前>.md`）に番号・反映先・状態つきで置く。まとめ役が原本へ取り込み、
  全件が片付いたら提案のファイルは消す（取り込んだ結果は §18 に残す）
- 事実（行数・ファイル・検査の挙動）には、確かめた commit と方法を添える。見積もりは「未計測」と書く
- 関数名で書く（行番号はずれる）
- 採否は User が決める（D-030）。決まったことは D-073 とこの文書に書く
- 実装はまだしない。試すのは branch の上だけ（develop の画面は本番。D-069）

## 1. 目的

- 型で、記録・同期・権限まわりの誤りを書いた時点で止める（AI が書くコードの誤りも含む）
- App.vue を役目ごとに分け、1つの変更で読む範囲を小さくする（AI のトークンとレビューの手間を減らす）
- 通ったところを読みやすく直し、同じ作りに戻らない決まりを置く
- どれも**利用者の画面を壊さずに**、少しずつ進める

## 2. 現状（2026-12-12・b5e854a）

| 項目 | 値 | 確かめ方 |
|---|---|---|
| app/src | 263 ファイル・約 56,700 行（テストを除く .js・.mjs・.vue） | `git ls-files` と `wc -l` |
| worker/src | 44 ファイル・約 10,700 行 | 同上 |
| shared | 9 ファイル・約 370 行。`package.json` は無い（lint は worker の `node_modules` で回す） | 同上 |
| App.vue | 4,901 行（script 約 3,500・template 約 700・scoped style 約 700） | 構造の検査の記録 |
| 大きいファイル | `scripts/structure-baseline.json` の 33 件。storeHandler.js 2,564・AxisAssignFocus.vue 2,370・InventoryTable.vue 1,888・useConfig.js 1,726・RoomDO.js 1,373・useSync.js 1,348・Worker の index.js 1,191・useStore.js 847 など | — |
| App のテスト | `app/src/App.*.test.js` 12 本・124 件。全部緑、手元で約 20 秒。App を組み立てて外から操作するだけで、中身（`setupState` など）は触らない。**関門の外**（`test:gate` が除外。`develop-preview.yml` の `UI tests (not a gate)`） | `npx vitest run src/App.`（b5e854a） |
| 画面を通る関門の E2E | `smoke.spec.js` の 2 本だけ。`tests/core/` は Worker を直接呼ぶ。`reconnect`・`back-button`・`stock-reopen`・`same-day-stocktakes` などの画面 E2E は関門の外 | `e2e/tests/` |
| 相手の版が分からないとき | `develop-preview.yml`・`production-backend.yml` は、本番の相手の SHA が空だと経路の突き合わせを**警告で飛ばす** | workflow |
| import の書き方 | 約 1,500 件。全部が拡張子つき（`./foo.js`）。テストの `vi.mock('….js')` は約 140〜155 か所 | grep |
| ソースのパスを名前で指す所 | 約 93〜110（数える範囲で違う）。他に structure-baseline の 33 件 | grep |
| 関数の大きさ（参考） | 関数 80 行超・複雑さ 20 超・入れ子 4 段超・引数 5 個超を ESLint で数えると、app 111 件（App.vue 13・useSync 11・useConfig 7 など）、worker 167 件（index.js 110 件。ほぼ経路の if の入れ子） | §10-2 の規則を一時的に足して `eslint src -f json`（b5e854a） |

道具: Vue 3・Vite 8（8.4.2）・Vitest 4・ESLint 10（flat config）・Wrangler 4（4.172.1。2026-12-13 に 4.173.1）・Node 24（CI）。

## 3. 決まったこと

### User が決めたこと（2026-12-12）

- **段階A（App.vue の分割）の間だけ、App のテスト（`App.*.test.js`）を関門に入れる**。D-069（関門は芯のテストだけ）の期間を区切った例外。
  入れるのは段階A の最初の commit、外すのは App.vue が 500 行以下になった commit。これで、分割は1責務ずつ develop へ直接 push してよい（PR は要らない）
- **DEP-002 は入れる**（2026-12-13）。段階0b の基準の SHA・lockfile は、DEP-002 が develop に入った後の版にする（§16-8）
- **Worker の経路を表にするリファクタリングは段階2 に入れる**（2026-12-13・§16-9）
- **棚卸の画面（template）へは provide/inject で渡す**（2026-12-13）。props で約80個を渡さず、App が `provideSessionScreen` で渡し、`components/SessionScreen.vue` が `useSessionScreen` で受ける（`composables/sessionScreenContext.js`。App の下でないところで使うと止まる）

### Claude と Codex で一致したこと

1. **検査を先に直す**。今の検査は拡張子 `.js`・`.vue` で対象を選んでいる。直さずに `.ts` を入れると、黙って検査の外に出る（§6）
2. **`.ts` は最初から `strict: true`**。移行中は `allowJs: true`・`checkJs: false`
3. **明示の `any` は原則禁止**。外からの入力は `unknown` で受け、今ある実行時の検証で絞る。
   外からの入力には HTTP・WebSocket・D1・**localStorage と D1 の JSON の列**（設定・スナップショット。古い版の形が残っている）を含める
4. **型の検査は build と別に回す**。Vite・wrangler は型を消すだけで、型の誤りでも build は通る
   - App: `vue-tsc --noEmit`（画面）。`app/src/workers/` の Web Worker は画面の設定から外し、別の tsconfig で**別の command** として回す（どの command にも入らない場所を作らない。CDX-14）
   - Worker: `wrangler types` で Env の型を作り、`tsc --noEmit`
   - shared: App・Worker の**両方**から検査する。加えて、実行環境に依らない shared だけの設定でも回す（片方の環境の型に寄らない）
5. **型の検査は既存の job の中で1回ずつ**（通常の CI・develop の配信前・本番 Worker の候補）。新しい job やブラウザは増やさない
6. **ESLint は TS の parser と既存の規則の維持から**。型情報を使う lint（遅い）と推奨セット全体は入れない。
   既存の日付の規則（`bugPatterns`）と Worker の禁止事項が `.ts` にも効くことを確かめる
7. **テスト・E2E・`scripts/` は JS のまま**
8. **App.vue は JS のまま分割する**。App.vue から切り出した新しいファイルも JS（中身は移しただけのコードのため）。
   「新しい製品コードは TS」は新しく書く機能に当てる。ルートの TS 化は薄くなってから
9. **最初に小さく試す**。わざと型エラー・lint 違反・500行超過を入れて、検査が本当に止めることを確かめる
10. **CI の時間は試して測る**（§5 段階0b）
11. **lockfile を変える作業（道具の追加）は Claude Code が行う**（D-065）
12. **品質の測定は配点なしの参考値から**（D-072 の承認が要る）。ARCH-02・ARCH-03 は変えない
13. **AGENTS.md を直すのは段階0c の commit と同時**。型の道具が入る前に「新しいコードは TS」の決まりだけが立つ期間を作らない

## 4. 論点ごとの案

| # | 論点 | 推し | 理由 | 捨てた案 |
|---|---|---|---|---|
| 1 | 範囲 | 新しい製品コードは TS（段階0c から）。既存は**名前を決めた重要な境界**（§5 段階3）から移す。触ったついでには移さない | 効果の出る所から。緊急の修正に移行を抱き合わせない | 一度に全部／期限も終わりも無い「触ったら移す」 |
| 1b | 終わりの条件 | 重要な境界の型エラー0件・App.vue が 500 行以下・残る JS の一覧（User 承認）で TS-001 を閉じる。全部の JS を0件にするのは別の判断 | 大きいファイルは改名すると新しいファイル扱いで500行の上限に当たる。全件 TS 化は大きいファイルの分割と一緒に決める | 全 JS が0件になるまで閉じない |
| 1c | 500 行を超える境界のファイル | ファイル全体は改名しない。型を付ける責務を 500 行以下の新しい TS のモジュールに切り出し、元の JS から呼ぶ（CDX-01） | 上限を迂回しない。分割と型付けを1回で済ませない | 拡張子を変えて上限を引き継ぐ |
| 2 | 厳しさ | §3-2・3。`noUncheckedIndexedAccess`（配列の添字・キーで引いた値に `undefined` を含める）は**入れる**（段階0b の試行で決めた。今の JS 全体を仮に `checkJs` で検査すると 3,900 件 → 3,987 件で +87 件・約2%。JS は型が `any` に寄るので小さく出る）（R-7） | 在庫・記録・設定はキーで引く所が多い | 先に緩い TS を広げる／全 JS に `checkJs` |
| 2b | 例外の管理（`any`・`@ts-expect-error`） | `@typescript-eslint/ban-ts-comment` を「説明があれば許す」にして理由はコードに書かせ、数は §11 で数える。推論で入る `any`（JS から読んだ値）は数に出ないので、段階3 の境界は入出力の型をレビューで見る | 帳面を別に持たない | 1件ずつ作業記録に理由・担当・見直し時期を書く（Codex 案。§15-5） |
| 2c | D1 の行（User 決定 2026-12-13） | 自分たちの migration で作った表の行は、列の型（NOT NULL か・TEXT か INTEGER か）を `worker/src/d1Rows.ts` に表ごとに宣言し、`db.prepare(...).first<Row>()`・`.all<Row>()` で受ける。JSON の列を解いた中身・HTTP の本文・WebSocket は今までどおり `unknown` で受けて絞る | 自分たちの表の形は migration が決める。行を unknown で受けると、検証の無い所で比べる式を書き換え、1ファイルずつテストを足すことになり、動きを変えない移行として危ない | 行も unknown のまま使う所で絞る |
| 3 | 道具 | §3-4〜7。生成した Worker の型は commit し、`wrangler types --check` で古さを見る。生成した型は500行の上限と TS の割合の集計から外す | 道具を増やさない | Vite の型検査 plugin・テストの一括改名 |
| 3b | import の書き方 | **(a) に決めた**（段階0b の試行。App の側: Vite の build・Vitest・vue-tsc が `./useBusy.js` から `useBusy.ts` を読み、`vi.mock('…/useBusy.js')` も効く。wrangler・Node・Web Worker の `new URL(…)` は Worker 側の試行で確かめる）。(a) 今の `./foo.js` のまま `.ts` を読ませる (b) `./foo.ts` と書く。Vite 8.4.2 は読み込む側が JS でも `.js` → `.ts` を探す（`tryCleanFsResolve` の `isPossibleTsOutput`）。Vitest・wrangler（esbuild）・Node・`vue-tsc`・`vi.mock` の path・Web Worker の `new URL(…)` で動くかを試す | (a) なら import と `vi.mock` を書き換えずに済む | — |
| 4 | 順番 | 段階A（App.vue の分割）は道具が要らないので**すぐ始められる**。並行して 0a → 0b → 0c → shared → Worker の小さいモジュール → 重要な境界 → App.vue のルート | 分割と Worker は触るファイルが重ならない | 直列／4,901行のまま先に TS 化 |
| 5 | App.vue の目標 | 途中 800 行以下、最後 500 行以下（ルートは起動・依存の組み立て・上の層の描画だけ） | template だけで約700行あるので、500行には template の分割が要る | — |
| 5b | CSS | それを使う画面と一緒に移す | まとめて先に出すと行数だけ減って分割が進んだように見える | `<style scoped src>` で先に700行を出す |
| 6 | 名前を指す所 | 検査を先に直し（§6）、実ファイルの改名と参照の更新は同じ commit。最初は `git mv` と検索で | 道具を先に作らない | `.js` の一括置換／見つからない参照を黙って飛ばす／見つからないとき `.ts` を探す |
| 7 | 新旧の版の互換（CDX-03） | 入口（Worker の `index.js`・App の API を呼ぶ所）の名前を変える回だけ、相手の本番 SHA が分からなければ配信を止め、古い版と新しい版の組み合わせを試す。それ以外は今の警告のまま。改名の回は、判定の範囲を「本番に出ている版〜候補」にする（直前の push との差だけで見ると、改名の commit を飛び越えた配信を拾えない）。配信の後に、本番の画面の版（画面の表示）と Worker の版（Production Backend の apply）を確かめ、試験の結果をその SHA の組にひも付けて作業記録に残す。組み合わせが変わったら試し直す（CDX-12） | 毎回試すと E2E が倍になる。保存の形と通信の約束は変えない（§14）ので、危ないのは入口の改名 | 毎回、古い版との組み合わせを試す |

## 5. 段階の計画

| 段階 | 中身 | 完了の条件 | 確かめ方 | 戻し方 |
|---|---|---|---|---|
| 0a 検査（済み 2026-12-12） | §6 の検査を `.ts` に対応させる。古い版（本番の SHA）を読む検査は、**その版のツリー**から入口のファイルを探す | 製品の `.ts` が既存の検査から1つも抜けない | 一時的な入力で、500行超過・禁止の依存の向き（型の位置の `import('…')` も）・`.ts` にだけある API 呼び出し・Worker の禁止規則が検出されること。**TS の書き方**（型の注釈・`as const`・`fetchJson<T>('/x')`）を含む入力でも、経路・メッセージの種類・API 呼び出しを数え落とさないこと。CODE-02（`lintWarnings.mjs`）が `.ts` の関数の大きさの違反を数えること（parser は 0b で渡す）。代表のファイルを改名する前と後で、経路・API 呼び出し・WS のメッセージの種類の**集合**（件数だけでなく中身）が同じであること、TS 側にだけある未実装の呼び出しで関門が落ちること（JS と TS が混ざる間は、一部を読み落としても全体は0件にならないため。CDX-13）。古い JS の Worker × 新しい TS の App、新しい TS の Worker × 古い JS の App の両方で経路の突き合わせが合うこと。候補が複数・見つからない・経路が0件は失敗 | 製品の改名より前なので、この commit だけ戻せる |
| 0b 試行（branch。済み 2026-12-13・下の「段階0b の結果」） | ・tsconfig を**動く場所ごとに4つ**（画面＝DOM、`app/src/workers/` の Web Worker、Cloudflare Worker＝workers-types、`shared/`。shared は app と worker の両方から `include`）<br>・型の宣言 `env.d.ts`（`vite/client`・`virtual:pwa-register/vue`・`*.vue`・`ImportMetaEnv` の `VITE_SYNC_WORKER_URL`・`VITE_POSTHOG_KEY`）<br>・devDeps（typescript・vue-tsc・typescript-eslint）。**依存の更新の担当（DEP-001 など）と基準の SHA・Node・lockfile をそろえてから**<br>・`typecheck` の script・`wrangler types`<br>・shared の1モジュールと、App の composable・小さな SFC を1組 TS に | 4つの tsconfig（画面・Web Worker・Cloudflare Worker・shared）それぞれにわざと型エラーを1つ入れ、対応する関門が落ちる（CDX-14）。わざと入れた lint 違反を拾う。TS にしたモジュールにわざと関数の大きさの違反を入れ、ESLint の警告と CODE-02 の数の**両方**に出る（対象のファイル・規則・command を記録。JS と Vue の警告も今までどおり数える）。App の SFC・Vitest の JS テスト・wrangler のローカル実行が同じ shared を読める。§4-3b と §4-2 の `noUncheckedIndexedAccess` が決まる | 関門すべて。**同じ job の構成・同じ区間**で基準と候補を比べ、型検査の時間と配信前の経過時間を別々に3回ずつ測る（`scripts/health/delivery.mjs`）。キャッシュの条件と SHA を記録。中央値で +30 秒を超えたら置き方を見直す（branch の値は仮の判定。0c で本番の値を確かめる） | 試行のコードを先に、道具と設定を後に戻す |
| 0c develop へ（済み 2026-12-13・下の「段階0c の結果」） | 最初の `.ts` を develop に入れる commit で、型の検査を関門に入れ、AGENTS.md を直す（§3-13） | 通常の CI・develop の配信前・本番 Worker の候補の3か所で型の検査が走る | CI の結果と画面の SHA。配信までの時間を本番の値で確かめる | `git revert` |
| A App.vue の分割（JS のまま。済み 2026-12-13・App.vue 473 行） | §7 の順に1責務ずつ。最初の commit で App のテストを関門に入れる（§3） | 途中 800 行以下 → 最後 500 行以下。最後の commit で App のテストを関門から外す | §7「毎回確かめること」 | 1責務の commit を戻す。後の commit が依存していれば branch で逆順に戻して確かめる |
| 1 shared（済み 2026-12-13・`quality-foundation/tasks/TS-001.md` の「段階1」） | 9 ファイル | shared に `.js` が0件 | 関門すべて | `git revert`。shared の改名は両方の流れに響くので、入れる担当を1人に決める |
| 2 Worker | 小さいモジュールから。入口（`index.js`）・`constants.js`・RoomDO・storeHandler は後（§4-1c）。`index.js` の経路を表にする「直す」を含む（§16-9。改名と別の commit にし、経路・認可・本文の上限を数える検査が同じ経路の集合を拾うことを確かめる） | 段階3で名前を決めた境界まで | worker のテスト・E2E core・経路の突き合わせ（両向き）。本番に出るのは User の Production Backend のボタンを押したときだけ | 本番に出る前: コードを戻して候補を確かめ直す。出た後: revert の候補を User が本番の手順で出す。D1・DO の migration は含めない |
| 3 重要な境界 | 下の表 | 決めた範囲の型エラー0件 | 決めた範囲のファイルを列挙し、検証していない値や違うメッセージの型を渡す誤りを型の検査が止めることを確かめる。認証・店の分離・同期・記録の unit と E2E。入口を改名した回は古い本番 Worker × 候補の App（とその逆）を試す（§4-7）：認証・再接続とセッションの分離・古い下書きの復旧・確定の記録と監査の指紋。DO のクラス名・binding・保存の形は変えない | 改名・型・参照を同じ単位で戻す。保存の形は変えないので、コードを戻せば戻る |
| 4 閉じる | 残る JS と例外の一覧を作り、User が承認 | §4-1b | 対象の SHA・command・対象ファイル数・例外の数・CI の時間を作業記録に | 測定の追加は別に戻せる形にする |

### 段階0b の結果（2026-12-13・branch `ccr-c2d9f258-svibup`。App 側 3ecd9f5・a826c2d、Worker と shared 側 3244fcd・990a81c。develop には入れていない）

- 道具: typescript **6.0.3**（`~6.0.3`）・vue-tsc 3.4・typescript-eslint 8.75。TypeScript 7.0（Go の版）は JS の API が無く、vue-tsc と typescript-eslint（6.1 未満まで）が動かないので使わない
- 設定: `app/tsconfig.json`（画面・DOM。shared の `.ts` も含む）・`app/tsconfig.worker.json`（`src/workers/`・WebWorker）・`app/env.d.ts`。`npm run typecheck` が両方を回す。strict・`noUncheckedIndexedAccess`・`allowJs`・`checkJs: false`
- ESLint（関門と CODE-02）は `.ts` と `<script lang="ts">` を typescript-eslint の parser で読む。`no-undef` が TS の型の名前を知らない名前と言わないよう、scope の解析に lib を渡す
- TS にしたもの: `composables/useBusy.ts`・`BusyOverlay.vue`（`lang="ts"`）。呼び出し側の import と `vi.mock` は書き換えていない
- わざと入れて止まったもの: 画面の `.ts` の型エラー・SFC の script と template の型エラー・Web Worker の `.ts` の型エラー（DOM の名前を使う誤りも）・JS のモジュールに無い名前の import・`.ts` の日付の規則（lint）・`.ts` の関数の大きさ（ESLint の警告と CODE-02 の数の両方）
- 関門（手元）: build・`test:gate`（190 ファイル・1687 件）・typecheck 0件・構造・経路・docs・決まりの検査。CI は全部緑
- Worker と shared: worker に typescript 6.0・typescript-eslint（DEP-002 の小さい更新 = wrangler 4.173.1 の後の版が基準）。`wrangler types` の `worker-configuration.d.ts`（約 17,000 行。Env と実行環境の型）を commit し、`wrangler types --check` で古さを見る。`worker/tsconfig.json` は DOM を入れない。`shared/tsconfig.json` はどちらの実行環境の型も入れない（両方にある名前を使うときに宣言を足す）。worker の `npm run typecheck` が「生成した型の古さ・Worker・shared だけ」を回す。shared の ESLint の設定は worker の依存から typescript-eslint を読む
- TS にしたもの: `shared/itemId.ts`。呼び出し側（`app/src/services/itemId.js`・`worker/src/itemId.js`）の import は書き換えていない。Vitest（App・Worker）・wrangler の bundle（esbuild）・ローカルの wrangler（E2E core 40 件）が `.ts` を読む。Web Worker の `new URL('…worker.js')` も、改名して試すと Vite が `.ts` を build した（試しただけで戻した）
- Worker と shared でわざと入れて止まったもの: Worker の `.ts` の型エラー・DOM の名前（`document`）・binding の取り違え（`env.IMAGES` を D1 として返す）・shared の型エラー（shared だけ・Worker・画面の3つの検査で）・shared で片方の環境だけの名前（`window`・`Request`）・lint（shared の日付の規則・Worker の `Math.random`）・wrangler.toml を変えて型を作り直さない（`--check` が落ちる）・関数の大きさ（CODE-02 の worker・shared の数）
- CI の時間: App の Typecheck は 4・5・7・4 秒、Worker の Typecheck は 2 秒（ci.yml の別の手順）。App の job は 61〜93 秒で、基準の直近7回（67〜88 秒・中央値 77 秒）と同じ幅。+30 秒の目安に遠い
- 注意: 3ecd9f5 は型を付ける前の改名（`useBusy.ts` の中身が JS のまま）を含み、その commit だけでは typecheck が通らない。develop に入れるとき（0c）に commit を分け直した

### 段階0c の結果（2026-12-13・develop。29a4edd・74ecd43・4e7b6ae・c04eed6）

- 29a4edd 道具と関門: 0b の tsconfig（画面・Web Worker・Cloudflare Worker）・devDeps・`env.d.ts`・`worker-configuration.d.ts`・ESLint の parser を移し、`npm run typecheck` を `ci.yml`・`develop-preview.yml`（配信前）・`production-backend.yml`（本番 Worker の候補）の3か所で関門にした。AGENTS.md に §17 の文案を入れた
- 74ecd43 検査: `quality/core-files.json`（QA-03 のカバレッジの範囲）のパスの実在を `check-docs-links.mjs` で見る。`shared/itemId.js` を改名すると、台帳を直し忘れてもカバレッジの include が何にも当たらず黙って範囲から抜けると分かったため。段階1 で shared を全部改名するときも効く
- 4e7b6ae 型: `useBusy.ts`・`BusyOverlay.vue`（`lang="ts"`）・`shared/itemId.ts`・`shared/tsconfig.json`（worker の typecheck に入れた）。改名と型を同じ commit にした（3ecd9f5 の分け直し）
- c04eed6 参考の項目: ARCH-05 TS の割合（`scripts/health/tsRatio.mjs`・点なし・月1。rubric 3.5.0）。入れた時点で全体 3/336（App 2/283・Worker 0/44・shared 1/9）
- 手元: typecheck 0件（App 約5秒）・`test:gate` 1782 件・Worker 1179 件・build・`wrangler deploy --dry-run`・構造・経路・docs・決まり・基準の検査。shared と App の `.ts` にわざと入れた型エラーを両方の typecheck が止めた
- CODE-02 は 0c の前後で同じ 1041（基準 1029 との差は段階A の commit から。0c の変更では増えていない）

### 段階3 の対象（案。§16-5 で詰める）

型で止める誤りと、実行時のテストで確かめる動きを分けて書く（CDX-09）。

| 境界 | 今の入口 | 型を付ける責務 | 残す JS | 型で止める誤り | 実行時に確かめる動き（既存のテスト） |
|---|---|---|---|---|---|
| 共有の決まり | `shared/` の全部 | 全部 | なし | 型エラー0件 | 既存の shared のテスト |
| Worker の入口 | `index.js`（1,191行。経路を表にして 1,058行。振り分けと経路の型は `routeTable.ts`・応答は `httpResponse.ts`・操作者と店と権限は `routeGuards.ts`） | 経路の表・Env と Binding・認証済みの操作者と店と権限を決める所 | 個々の経路の中身（handler） | Binding の取り違え・操作者の型 | 経路の突き合わせ（両向き）・authz の台帳（権限の無い操作者の確定は断る・別の店の値が混ざらない） |
| 同期のメッセージ | `RoomDO.js`（1,373行）・`useSync.js`（1,348行） | 送る・受けるメッセージの型（shared に置く） | DO・composable の中身 | 違う形のメッセージ | E2E core の同期・別のセッションの値が混ざらない |
| 記録 | 棚卸の確定・監査の記録と封（`ledgerHash`・`auditDigest`）へ渡す値 | 渡す値の型 | — | 封に渡す値の欠け | 封の鎖のテスト |
| App の API・下書き | `useStore`・`useAuth`・下書きの保存 | API の応答・localStorage の形 | — | 応答の形の取り違え | 古い下書きが再読み込み後に戻る（`App.auditPersist`・`App.authLoss`） |
| App.vue のルート | 分割後の App.vue | 全部 | なし | 型エラー0件 | App のテスト・smoke。この回は関門から外れた App のテスト全件を**明示して回し**、結果を作業記録に残す（CDX-15） |

型を宣言するだけでは誤りは止まらない。たとえば RoomDO と useSync は `JSON.parse` で受け、送る所で `JSON.stringify` を直接呼んでいる（RoomDO 27 か所・useSync 26 か所）。送る所が JS のままなら、違う形を送っても型の検査は止めない。
そこで境界ごとに、次の3つを決めてから型を付ける（CDX-11）。

- **入口と出口**: WS は送る向き・受ける向きごとに、型の付いた関数（TS）を1か所通す。直接の `JSON.stringify` は、その関数へ寄せる
- **生のデータと確かめたデータを分ける**: HTTP・D1・下書きは、生の値（`unknown`）を今ある検証で絞ってから型の付いた値にする。型の決め打ち（`as`）で受けない
- **型が効く範囲**: JS のまま残す呼び出し元は回帰テストで守り、型が守る範囲と守らない範囲を作業記録に書く

確かめ方: 本当に送る・記録する経路につながる TS の所で、違う形のメッセージ・欠けた記録・確かめていない値が型の検査で止まること。

## 6. 改名の前に直す検査（確かめた場所）

0a の担当は、ここに無い所も探して足すこと。

**段階0a で直した（2026-12-12）**: 拡張子と入口の決まりを [`scripts/sourceFiles.mjs`](../scripts/sourceFiles.mjs) に寄せ、下の表の検査がそれを使う。
入口（Worker のルーター）は**その版の** `worker/wrangler.toml` の `main` から、RoomDO・constants は拡張子だけ違う候補からちょうど1つを探す（0件・複数は失敗）。
`check-structure` は行の途中の `import('…')`（型の位置）も、循環（`cycles.mjs`）は `./foo.js` と書いた import から `foo.ts` も辿る（`import type` は数えない）。
`check-docs-links` は constants が `.ts` なら Node の型の除去で読む（Node 22.18 以降）。gate の lint 3つと CODE-02 は `.ts` も対象（TS の parser は 0b。それまで `.ts` は構文エラーで落ちる）。
確かめたこと（一時的な作業ツリー。新しい検査は全部止め、直す前の検査は全部素通りした）: 500行超の `.ts`・型の位置の `import('…')` と `import type` で app → worker・
`fetchJson<T>(…)` と `as const` を含む `.ts` にだけある未実装の呼び出し・Worker の `.ts` の CREATE と `Math.random`・shared の `.ts` の日付の規則・`./b.js` → `b.ts` の循環・
`.ts` の関数の大きさ（CODE-02）。index・RoomDO・constants を `.ts` へ改名した前後で、経路・API 呼び出し・認可の照合先（WS のメッセージの種類を含む）・本文の上限のケースの**集合**が同じ。
古い JS の Worker × 新しい App、改名した Worker（作業ツリーと commit の ref の両方）× 古い App で経路の突き合わせが合う。`apiDoc`・`bodyLimit` のテストは改名後も通る。
改名すると、文書のリンク・AGENTS.md の主要ファイル・structure-baseline が落ちる（気づける。§4-6 のとおり同じ commit で直す）。単体テストは `scripts/health/sourceFiles.test.mjs`。
CODE-02 は `shared/` も数える（足したときの警告1件 = `configPatch.js` の `diffConfig` の複雑さ 22。基準値を 1030 に上げ（User 承認）、同日 `diffConfig` を分けて 1029 に戻した）。
**残り**: ~~`spreadsheetWorkerClient.js` の Web Worker の名前は §4-3b（0b）で試す~~ 2026-12-20 に `spreadsheetImport.worker.ts` へ改名し、build した Worker を Chromium で動かして確かめた（REF-001 取込）。`quality/*.json` などパスを名前で持つ所は改名の commit で直す。

| 場所 | 今の作り | 直さないと |
|---|---|---|
| `scripts/check-structure.mjs` の `isSource`・`isTest`・ファイルの列挙 | `.js`・`.mjs`・`.vue` だけ | `.ts` が500行の上限と依存の向きの検査から外れる |
| `scripts/check-api-contract.mjs` の App 側の走査 | `.js`・`.vue` だけ | `.ts` の中の API 呼び出しを数えない |
| `scripts/check-api-contract.mjs` の `WORKER_ROUTER` と `--worker-ref`・`--app-ref` | `worker/src/index.js` 固定。`develop-preview.yml` は本番 Worker の SHA、`production-backend.yml` は本番の画面の SHA を読む | 改名すると古い版か新しい版のどちらかが読めない |
| `scripts/check-docs-links.mjs` の経路の照合 | `worker/src/index.js` を直接読む | 改名で落ちる |
| `scripts/check-docs-links.mjs` の定数の照合 | `worker/src/constants.js` を JS の data URL として実行 | TS の書き方を実行できない。`constants` の改名は最後に置くか、JS のまま残す |
| `worker/test/apiDoc.sqlite.test.js`・`worker/test/bodyLimit.sqlite.test.js` | `../src/index.js` を import し、同じファイルを `readFileSync` で文字として読んで経路を数える | 入口の改名で落ちる。import の解決だけ試しても、文字で読む所は確かめられない（CDX-13） |
| `scripts/health/ledgers.mjs` | `index.js` の経路と `RoomDO.js` の `case '…':` を文字で読む | 改名で落ちる。型の書き方で読み落としうる |
| `scripts/check-rules.mjs` の Worker のソースの列挙 | `.js` だけ | `.ts` が CREATE の検査から外れる |
| `scripts/health/cycles.mjs` の `resolveImport` | `.js`・`.mjs`・`.vue`・`index.js` を試す | `.ts` への依存を辿れず、循環を見落とす |
| `app/eslint.config.mjs` | `files: ['**/*.{js,vue}']`（日付の規則 `bugPatterns` も） | `.ts` が lint と日付の規則から外れる |
| `scripts/health/lintWarnings.mjs`（CODE-02） | **自前の設定**（`overrideConfigFile: true`）で `files: ['**/*.{js,vue}']`・`app/src` と `worker/src` だけ・parser は既定 | `.ts` と `shared/` が関数の大きさと推奨ルールの数から外れる。改名で数が減ったように見える。TS の parser が無いと構文エラーが `parse` として数えられる。**改名だけの commit では `lint-baseline.json` を下げない**（R-8） |
| `worker/eslint.config.mjs`・`shared/eslint.config.mjs` | `files: ['**/*.js']` | `.ts` が lint されない |
| `worker/wrangler.toml` の `main` | `src/index.js` | 入口の改名で build が落ちる（気づける） |
| `app/src/utils/spreadsheetWorkerClient.js` | `new URL('../workers/spreadsheetImport.worker.js', import.meta.url)` とファイル名を文字で持つ | Web Worker の改名で読めなくなる。§4-3b で試す |
| `app/vitest.config.js` の include、Worker のカバレッジの対象 | `.test.js` | テストは JS のままなら影響なし。カバレッジの対象は `.ts` を足す |
| `quality/*.json`・`structure-baseline.json`・docs の `covers`・AGENTS.md | パスを名前で持つ | `covers` は改名で「古い候補」に出る。`reviewed` は**文書をコードと突き合わせてから**今日にする |

## 7. App.vue の分け方

### 単位

役目ごとの composable、または小さな component。今のコメントの見出し（`// ──`）は調べるときの目印に使い、機械的には切らない。
状態は今の持ち主か、移した先のどちらか1つだけに持たせる（汎用の store に寄せない）。

### 順番（依存の少ない方から。危ない所は後）

1. 独立した小さな知らせ1つ（toast・チャットの知らせ・レビューのお願い・最初の案内・意見の送信のどれか）
2. 残りの知らせ、日付・CSV の書き出し・Undo
3. デスクトップの外枠
4. 画面の行き来（既存の `nav.js` を使う。独立ページの戻り先・端末の戻る・App の層）
5. 入力（検索・音声・テキスト検索・確認・候補・表の操作・品目のフォーム）
6. 同期の受け口（発注数の同期・品目リストの同期・オフラインの記録・あとで数える）
7. 起動・認証の復元（起動の画面）
8. 棚卸の流れ（下書きの保存・D1 への保存・セッションの管理・タイマー）。一番危ない

### 1回の大きさ

1責務を1 commit。動かすのは目安 200〜400 行。4,901 行から 500 行までは 4,401 行減らすので、少なくとも 12 回の移動になる（§7 の8つの手順は責務のまとまりで、回数ではない）。最初の数回の結果で、回数とセッション数を §13 に出し直す（CDX-16）。新しいファイルは500行まで。関数の名前は変えない（リファクタリングは別の commit。§9）。
基準値は毎回 `node scripts/check-structure.mjs --update` で下げ、同じ commit に入れる。App.vue の行数を作業記録に残す。

### 毎回確かめること

- 関門（自動）: build・`test:gate`・**App のテスト**（段階A の間）・E2E core と smoke・構造とルールの検査
- 手で: `cd e2e && npm run shots`（`e2e/.shots/*.png` と `summary.md`）
- 移した責務の操作を手で: 画面の行き来なら戻る・再読み込み・閉じる／下書きならセッションの切り替え・再読み込み後の復旧／同期なら2端末で参加・再接続・確定後の反映
- 移した所の `ref` の持ち主・`watch` の順番・登録と解除の対・初期化の時・CSS の効き方（`scoped`・子の root・`:deep()`・スマホとデスクトップ）

### 危ない回の前に

5〜8 の前に、移す責務に当たる既存の画面 E2E（`reconnect`・`back-button`・`stock-reopen`・`same-day-stocktakes` など）を関門へ上げるか決める。
**決めるまで手順5 に入らない**。手順4（画面の行き来）の回は、関門の外の画面 E2E `back-button` も手で回す（App の戻る・再読み込みのテストは段階A の間は関門で回る。CDX-15）。決めるのは手順4 を終えた時点（§16-10）。新しく書く前に今あるものを使う。
上げたものは段階A の終わりに App のテストと一緒に外すか、残すかを決める（§16-6）。
→ **上げないと決めた**（User 2026-12-13・§16-10）。手順5〜8 の各回で、当たる画面 E2E を手で回して作業記録に書く。

起動・同期・棚卸・認可に触れる回は、着手の前に「移す動き」と「それを守るテスト」を対応づけて作業記録に書き、その成功を入れる条件にする（CDX-09）。
例: 古い下書きが再読み込み後に戻る／別の店・別のセッションの値が混ざらない／権限の無い操作者の確定は断る。変更に合うものを既存のテストで確かめる。

旧版との互換を支える処理（届いた WebSocket のメッセージを読む・古い下書きや設定を読む・欠けた項目に既定の値を入れる）を、名前を変えずに切り出す回も、
古い形の入力でそれを確かめるテストがあることを入れる条件にする（例: `App.auditPersist` の「audit キーの無い旧下書きでも壊れない」）。
無ければ、移す前に古い形の入力のテストを1本足す。起動・下書きの回は、PWA の更新（前の版を開いた状態から新しい版へ）とオフラインからの復帰で下書きが残ることも手で確かめる（`app/vite.config.mjs` の PWA。CDX-15）。試験環境で古い版と新しい版を組み合わせる試験は、入口の名前を変える回だけ（§4-7・D-073）（CDX-10）。

## 8. 並行作業

- 担当を3つに分ける
  - **土台**（0a・0b・0c、CI・全体の glob・共用の設定・lockfile）: Claude Code 1人
  - **App.vue**（段階A と、そこから切り出すファイル・structure-baseline の App.vue の行）: 1人に固定
  - **Worker の独立した所**（段階2）: 別の担当でよい
  - 2026-12-13（User）: 段階A の後は「App 側」と「shared と Worker 側」の2つのセッションに分けた（中身は `quality-foundation/tasks/TS-001.md` の担当）
- shared の改名・共有の約束（メッセージの型）・lockfile に触れる変更は、1つずつ順に入れる
- App.vue に触れる機能の追加: 分割している責務に触れるものは待ち行列に入れる。新しい component・composable として作っておき、つなぎ込みは App.vue の担当に頼む。緊急の修正は先に通し、分割の側が合わせる
- D-027（機能の不足と実使用の不具合を先にする）は TS-001 の間も変わらない。分割の回と機能・不具合の修正がぶつかったら、機能と修正を先に通し、分割の回をずらす（R-13）
- **生成した Worker の型**: wrangler の版や `compatibility_date` を上げる commit で必ず作り直す（`wrangler types --check` が古いと判定し、関係のない修正まで止めるため）。依存の更新の担当（DEP-001 など）の仕事に含める。型の検査が修正と関係のない理由で落ちたら、関門は緩めず、落とした変更の担当が直す
- task-list には段階ごとに行を作る（例: TS-001 の下に 0a〜4）。REF-001 の App.vue の部分は段階A へ移す
- HEALTH-001（採点）・DEP-001（依存）と触る所が重なる。時期を担当と合わせる

## 9. 通ったところのリファクタリング

移行と分割で多くのファイルを読む。そのとき**必要なところだけ**読みやすく直す。全体を掃除する作業にはしない。

### 決まり

1. **commit を3種類に分ける**: 「移す」「直す（リファクタリング）」「型を付ける」。1つの commit に混ぜない。
   どれも動きを変えない。壊れたときにどれが原因かを分けるため
2. **直すのは、その段階で読んだ・移したところだけ**。ついでに見つけた遠くの問題は直さず、task-list か作業記録に1行で残す
3. **テストが守っているところだけ直す**。守っていなければ、先にテストを足すか、直さない
4. **直す理由がはっきりしているものだけ**: 下の「直すもの」に当たり、次に読む人（AI を含む）の手間が減るもの
5. 1回の直しは小さく（目安 200 行の差分まで）

### 直すもの

- 使っていない関数・変数・import・古い分岐（呼ばれていないことを grep とテストで確かめてから消す）
- 同じことをする処理が2か所以上（1つにまとめる。shared・utils の既存の関数があればそれを使う）
- 長い関数・深い入れ子（早めに return する・小さい関数に分ける。§10-2 の上限を目安に）
- 名前が中身と合わない（呼び出し元を全部直す）
- 数字や文字の決め打ちが2か所以上（定数にする。Worker は `constants.js`）
- 状態の持ち主が2つある（片方にする）
- 段階A で増えた lint の警告（CODE-02）。段階A の間は直さず、終わってから基準 1029（`quality/lint-baseline.json`）以下へまとめて戻す（User 2026-12-13）。0c の時点で 1041（関数の大きさ 284／基準 278・それ以外 757／基準 751）。→ **戻した**（2026-12-13・1025、関数の大きさ 274・それ以外 751。基準も下げた）

### 直さないもの

- 動き・画面・文言・保存の形・通信の約束（§14）
- 書き方の好みだけの変更（並べ替え・空行・括弧の付け方）
- 新しい仕組みや道具の導入（状態管理の道具など）

### 確かめ方

「直す」commit は、「移す」commit と同じ関門と手の確認（§7）を通す。消したものと、まとめたものの一覧を commit に書く。

## 10. 同じ作りに戻さない決まり（採用・D-073。正本は [`standards/code-structure.md`](standards/code-structure.md)）

App.vue が大きくなったのは、新しい機能をルートに書き足し続けたため。行数の上限（structure-baseline）が入ったのは最近（HARN-001）で、
関数の大きさと置き場所の決まりは今も無い。今ある仕組みを使い、足すのは必要なものだけにする。

| # | 決まり | 守らせ方 | 新しく要るもの |
|---|---|---|---|
| 1 | **ルートと入口は組み立てだけ**。App.vue は起動・依存の組み立て・上の層の描画だけ。Worker の `index.js` は経路を handler へ渡すだけ。新しい機能は新しい composable・component・handler に書き、そこへつなぐ | 大きいファイルは今の行数を超えられない（structure-baseline。今もある）。App.vue は分割の後 500 行が上限になる。feature-checklist に1行 | feature-checklist の1行 |
| 2 | **関数の大きさ**: 1つの関数は 80 行まで・複雑さ 20 まで・入れ子 4 段まで・引数 5 個まで（目安。根拠は §2 の実測） | ESLint の `max-lines-per-function`・`complexity`・`max-depth`・`max-params` を**警告**で足し、CODE-02（推奨ルールの警告数）で数えて増やさない。基準値は関数の大きさ（`size`）とそれ以外（`other`）を分けて持ち、別々に比べる（R-9・済み）。分割で減った分は同じ commit で下げる。関門にはしない | ESLint の設定4行。CODE-02 の基準値を上げる（D-072 の承認） |
| 3 | **1つのファイル・composable は1つの役目**。状態の持ち主は1つ。役目を一言で言えないファイルは分ける | レビューで見る（機械では見ない）。feature-checklist に1行 | feature-checklist の1行 |
| 4 | **新しい製品コードは TS**（段階0c から） | 型の検査は新しい `.js` や `lang="ts"` の無い SFC を止めない（`allowJs`・`checkJs: false`）。段階A で App.vue から切り出すファイルは JS の例外。段階A の間はレビューで見て、段階A が終わったら `check-structure.mjs` で src の新しい `.js` と `lang="ts"` の無い新しい SFC を止める（CDX-14） | `check-structure.mjs` に数行（入れた 2026-12-13。今ある分は `scripts/js-baseline.json`） |

置き場所: `docs/standards/code-structure.md`（規範）に置いた。AGENTS.md の段階2 の表と作業の進め方、feature-checklist の「10. コードの形」から指す（2026-12-12）。

足さないもの: 新しい検査の script・ファイルごとの例外の帳面・ファイルの行数の上限をさらに下げる（今の 500 行で足りる）。

## 11. 品質の測定（§15-8・9 で承認済み。D-072）

- 型エラー0件: 配信前の**条件**にする（関門）。採点の項目にはしない
- TS の割合: App・Worker・shared ごとに「型検査の対象の TS ファイル数 ÷ 製品のソースのファイル数」。`.vue` は TS の script を持ち検査の対象のものを数える。テスト・生成した型・スタイルは除く。月1回、**配点なし**の参考値
- 例外の数: 参考値として数える（承認済み）。`@ts-expect-error` の説明の有無（lint の規則）と、明示の `any`（禁止。例外の扱い）は別の規則として数える。関門にするかは試行の後で決める（未決。CDX-14・17）
- 関数の大きさ: §10-2 を CODE-02 の警告数に含める（新しい項目は作らない）。`size` と `other` を別々に比べる
- App.vue の行数: 作業記録に残す（ARCH-03 は大きいファイルの合計で、App.vue 単独ではない）

## 12. CI の時間（見積もり）

| 足すもの | 時間 | 確かめ方 |
|---|---|---|
| App のテスト（段階A の間） | 手元で約 20 秒（12 本・124 件。b5e854a） | CI では未計測 |
| 型の検査 | 手順だけで App 6 秒・Worker と shared 3 秒（develop の配信前・732e4cc）。job は App 95 秒・Worker 57 秒で、直近 11 回の成功（App 49〜89 秒・中央値 77 秒、Worker 31〜54 秒・中央値 42 秒）より 15〜20 秒長い（型の検査と、増えた devDeps の `npm ci`）。配信は E2E（92 秒）と並ぶ App の job が最長で、+30 秒の目安の中 | 段階0c で確かめた（1回。続く push で外れれば置き方を見直す） |
| ESLint の TS の parser・§10-2 の規則 | App の `eslint .` は手元で約3秒のまま（parser を足した後） | 段階0b |

## 13. 費用

- 段階0（a・b・c）: 2〜4 セッション
- 段階A: 8〜12 セッション。移動の commit は少なくとも 12 回（§7「1回の大きさ」）。最初の数回で出し直す
- 段階1〜3: 6〜12 セッション（重要な境界まで。全件の TS 化は含めない）
- 未計測の見積もり。段階0b の後に出し直す

## 14. 範囲の外

- API・WebSocket・保存の形・D1/DO の migration・認可と同期の仕様・画面のデザインと動き・文言
- テスト・E2E・`scripts/` の TS 化
- 型情報を使う lint・実行時の型の検証の道具（zod など）・D1 の型を作る道具・状態管理の道具・import の別名
- App.vue 以外の大きいファイルの分割（REF-001 の残り）。全件の TS 化はそれと一緒に別に決める
- 依存の版の更新（DEP-001）
- 本番 Worker への反映・顧客データの操作・有料の道具

## 15. User が決めたこと（2026-12-12・D-073）

全部「推し」のとおり（5 は Claude 案）。

| # | 問い | 決定 |
|---|---|---|
| ✅ | 段階A の間だけ App のテストを関門に入れる | はい |
| 1 | AGENTS.md の「TypeScript は不使用」をやめ、新しい製品コードは strict な TS で書き、既存は重要な境界から段階的に移しますか | はい |
| 2 | 全部の JS を TS にすることは今回の目標にせず、重要な境界と App.vue の分割の完了で TS-001 を閉じますか | はい |
| 3 | 小さく試した後、最初の `.ts` を develop に入れる commit で、型の検査を関門に入れ、AGENTS.md を直しますか | はい |
| 4 | App.vue の目標を、途中 800 行以下・最後 500 行以下にしますか | はい |
| 5 | 例外（`any`・`@ts-expect-error`）は、コードに理由を書かせて数だけ記録しますか | はい（コードに理由・数だけ記録） |
| 6 | 入口の名前を変える回だけ、相手の版が分からなければ配信を止め、古い版との組み合わせを試しますか（§4-7） | はい |
| 7 | リファクタリングは §9 の決まり（3種類の commit・通ったところだけ・テストが守る所だけ）で進めますか | はい |
| 8 | §10 の決まりを `docs/standards/code-structure.md` に置き、関数の大きさの4規則を警告として CODE-02 の基準値に含めますか（D-072） | はい（済み: 基準値 751 → 1029） |
| 9 | 型の検査の結果と TS の割合を、配点なしの参考値として足しますか（D-072） | はい（段階0c で入れる） |

## 16. 未決（各 agent が詰める）

1. **見直しの時点**: 試行の後の見直しを「6週間」と期限で置くか、段階ごとに置くか
2. **推論で入る `any`**: 段階3 の境界のレビューで足りるか
3. ~~**import の書き方**~~ 決定: (a) 今の `./foo.js` のまま（§4-3b）
4. **まとめ役**: Claude Code でよいか（User 確認待ち）
5. **段階3 の対象**: §5 の表で足りるか。足す・削るもの
6. ~~**画面 E2E の扱い**~~ 要らなくなった（2026-12-13）: §16-10 で関門へ上げないと決めた
7. ~~**`constants.js`**~~ 決定（2026-12-13 User）: TS にする（`constants.ts`）。check-docs-links は Node の型の除去で読む。App 側のコメントが指すパスは App 側のセッションが直す
8. ~~**DEP-002**~~ 決定（2026-12-13）: 元の DEP-002 は User の手元で消え、中身は分からない。issue #10 から作り直し、小さい更新（wrangler 4.173.1・eslint 10.17.0）を入れた版を段階0b の Worker 側の基準にする。メジャーの更新（vitest 5・web-push 4）は task-list の DEP-002 で後に
9. **§10-2 の数値**: 80 行・20・4 段・5 個でよいか。worker の `index.js` の入れ子 110 件は経路の書き方そのものなので、経路を表にするリファクタリング（経路の読み取りの検査 §6 と一緒に直す）は段階2 に入れる（User 決定 2026-12-13）。経路の表への変更は改名と別の commit にし、経路・認可・本文の上限を数える検査が同じ経路を拾うことを確かめる（CDX-13）。経路の表は 2026-12-14 に入れた（JS のまま表と振り分けに bbc1610、TS へ 9a22216・e9174a7・a60297c。旧と新の経路の集合を中身で比べて一致）。数値（80・20・4・5）は未決のまま
10. ~~**手順5〜8 の前の画面 E2E**~~ 決定（2026-12-13）: 関門へ上げない。手順5〜8 の各回は、移す責務に当たる既存の画面 E2E（`reconnect`・`back-button`・`stock-reopen`・`same-day-stocktakes` など）をその回で手で回し、結果を作業記録に書く

## 17. 文案（承認の後に入れる）

### AGENTS.md の技術スタック（「型なし」の行と置き換え。段階0c で）

> - 型は TypeScript へ段階的に移している（→ D-073）。新しい製品コードは `.ts`／`<script setup lang="ts">` で、`strict`。
>   ただし App.vue の分割（段階A）で切り出すファイルは JS のまま（段階A の後は `check-structure.mjs` が新しい `.js` を止める → `docs/standards/code-structure.md`）。
>   既存の JS は決めた順にだけ移し、ついでには移さない。テスト・E2E・`scripts/` は JS のまま。
>   移行中は `allowJs: true`・`checkJs: false`。外からの入力（HTTP・WebSocket・D1・localStorage）は `unknown` で受け、今ある検証で絞る。
>   明示の `any` は使わない（例外の扱いは D-073）。型の検査（`npm run typecheck`）は関門。build は型を見ない

### AGENTS.md のコミット前の検証（1行足す）

> - TS を触ったら: `app/` と `worker/` で `npm run typecheck`。中身は4つで、どれも抜かない:
>   画面（`vue-tsc --noEmit`）と Web Worker（`app/src/workers/` の tsconfig）は app で、Cloudflare Worker（`wrangler types` の型で `tsc --noEmit`）と shared だけの設定は worker で回す（shared には `package.json` が無い）。
>   ソースを改名するときは、検査・実行の設定・台帳・現行の文書が指すパスを同じ commit で直す

### AGENTS.md の作業の進め方（入れた。2026-12-12）

> - **コードの形**: ルートと入口は組み立てだけ。新しい機能は新しいファイルに書く。移す・直す・型を付けるは別の commit（→ `docs/standards/code-structure.md`）

### D-073（採用済み。本文は [decisions/D-073.md](quality-foundation/decisions/D-073.md)）

> D-073 — TypeScript の段階導入と App.vue の責務分割
>
> 2026-12-12 の調査で、App.vue は 4,901 行あり、起動・画面の行き来・入力・下書きの保存・同期の受け口・描画を持っていた。
> 新しい製品コードに strict な TypeScript を入れ、既存の JS は重要な境界から責務ごとに移す。
> 最初に `.ts` を既存の検査の対象に加え、本番の古い版との経路の突き合わせを保つ。小さく試して型の検査と CI の時間を確かめる。
> App.vue は JS のまま1回1責務で分け、残ったルートを TS にする。分割の間だけ App のテストを関門に入れる（D-069 の期間を区切った例外）。
> 移す・直す・型を付けるは別の commit にし、どの差分も保存の形・通信の約束・利用者の操作を変えず、配信前の関門を通す。
> 完了の条件は、App.vue の分割（500行以下）、決めた重要な境界の型エラー0件、残る JS の一覧の承認。全件の TS 化は別に決める。
> 品質の測定の追加は D-072 に沿って別に承認する。
> 捨てた案: 一度に全部を移す／JSDoc だけで済ませる／先に緩い TS を広げる／全 JS に `checkJs`／分割を毎回 PR にする。

## 18. 経緯と取り込んだ提案

- 2026-12-12 Claude Code の初案 → Codex の案 → 互いのレビュー → この原本（22a2732）→ 提案 R-1〜R-7（Claude）・CDX-01〜07（Codex）→ 取り込み（64488fd）→ D-073 採用（561537a）→ 2周目の提案 R-8〜R-11・CDX-08〜09 → 取り込み（001ff28）→ 3周目の提案 R-13・CDX-10 → 取り込み（bb8938e）→ 4周目の提案 CDX-11〜17 → 取り込み（43e846b）→ 5周目の提案 R-14 → 取り込み（この版）
- Claude 初案の誤りで直したもの: 直す検査を5か所としていた／Vite は JS からは `.js` → `.ts` を読み替えないとしていた（読み替える）／
  `check-docs-links.mjs` の無いファイルを飛ばす所を改名の穴としていた（定数の照合の所だった）／全 JS 0件を終わりにしていた（500行の上限とぶつかる）

| 提案 | 結果 | 取り込んだ所 |
|---|---|---|
| R-1・CDX-04 分割を関門が守っていない | 取り込み済み（User 決定: 段階A の間だけ App のテストを関門へ） | §3・§5 段階A・§7 |
| R-2・CDX-01 切り出したファイルの言語・500行の上限 | 取り込み済み | §3-8・§3-13・§4-1c・§5 段階3 |
| R-3 動く場所ごとの tsconfig | 取り込み済み | §5 段階0b・§6 |
| R-4 vue-tsc の型の宣言 | 取り込み済み | §5 段階0b |
| R-5・CDX-05 中身を文字で読む検査・`vi.mock`・生成した型 | 取り込み済み | §4-3・§4-3b・§5 段階0a・§6 |
| R-6・CDX-07 生成した型の更新・依存の順番 | 取り込み済み | §5 段階0b・§8 |
| R-7 strict で拾えない所 | 取り込み済み | §3-3・§4-2 |
| CDX-02 記録と認可の境界 | 取り込み済み | §5 段階3 の表 |
| CDX-03 新旧の版の互換 | 取り込み済み（変更あり: 入口を改名する回だけ。§15-6） | §4-7・§5 段階3 |
| CDX-06 CI の時間の測り方 | 取り込み済み | §5 段階0b・0c |
| R-8・CDX-08 CODE-02 が `.ts` を数えない | 取り込み済み | §5 段階0a・0b・§6 |
| R-9 CODE-02 が合計だけで比べる | 取り込み済み・実装済み（`lintWarnings.mjs` が `size`・`other` を別々に比べる） | §10-2・§11 |
| R-10・CDX-09 危ない回の前の E2E・境界ごとの必須回帰 | 取り込み済み | §5 段階3 の表・§7・§16-10 |
| R-11 採用後も「下書き」 | 取り込み済み（`status: 将来設計`） | 先頭・docs/README.md |
| R-13 D-027 との関係 | 取り込み済み | §8 |
| CDX-11 境界に実際のデータを通す | 取り込み済み | §5 段階3 の表の後 |
| CDX-12 改名回の SHA と試験結果 | 取り込み済み | §4-7 |
| CDX-13 部分的な読み落とし | 取り込み済み | §5 段階0a・§6・§16-9 |
| CDX-14 型検査の範囲と新しい JS | 取り込み済み（新しい JS は段階A の後に `check-structure` で止める案） | §3-4・§5 段階0b・§10-4・§11 |
| CDX-15 分割の後とルート TS 化の回帰 | 取り込み済み | §5 段階3 の表・§7 |
| CDX-16 回数の見積もり | 取り込み済み | §7・§13 |
| CDX-17 承認済みと未決の書き分け | 取り込み済み | §0・§10・§11・§16-8 |
| R-14 AGENTS.md の文案が CDX-14 に追いついていない | 取り込み済み（typecheck は app と worker で2つずつ、計4つ） | §17 |
| CDX-10 互換を支える処理を切り出す回 | 取り込み済み（変更あり: 環境を組み合わせる試験ではなく、古い形の入力のテストで確かめる。環境の組み合わせは入口を改名する回だけのまま。D-073 は変えない） | §7 |
