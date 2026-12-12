---
summary: TypeScript への段階的な移行と App.vue の分割の要件（下書き）。各 agent が詰め、採否は User が決める（TS-001）
status: 下書き
reviewed: 2026-12-12
---

# TypeScript 移行と App.vue 分割の要件（TS-001）

外部の指摘は2つ。「型が無い」「App.vue が 4,901 行ある」。User は TypeScript を使いたい。
AGENTS.md の「型なし（TypeScript は不使用）」を変える判断になる。

この文書は**要件を詰めるための下書き**。コード・設定はまだ何も変えていない。
Claude Code の案と Codex の案を突き合わせ、一致した所・分かれた所・未決を分けて書いた。

## 0. この文書の使い方（各 agent へ）

- 詰めた結果はこの文書を直接直す。分かれている論点は §4 の表に自分の案を1行足し、§12 の未決に問いを足す
- 事実（行数・ファイル・検査の挙動）を書くときは、確かめた commit と方法を添える。見積もりは「未計測」と書く
- 採否は User が決める（D-030）。§11 の問いに User が答えたら、答えをこの文書と D-073（案）に移し、
  AGENTS.md を直してから実装の段階に入る
- 実装はまだしない。試すのは branch の上だけ（develop の画面は本番。D-069）

## 1. 目的

- 型で、記録・同期・権限まわりの誤りを書いた時点で止める（AI が書くコードの誤りも含む）
- App.vue を役目ごとに分け、1つの変更で読む範囲を小さくする（AI のトークンとレビューの手間を減らす）
- どちらも**利用者の画面を壊さずに**、少しずつ進める

## 2. 現状（2026-12-12・e5121fb）

| 項目 | 値 | 確かめ方 |
|---|---|---|
| app/src | 263 ファイル・約 56,700 行（テストを除く .js・.mjs・.vue） | `git ls-files` と `wc -l` |
| worker/src | 44 ファイル・約 10,700 行 | 同上 |
| shared | 9 ファイル・約 370 行 | 同上 |
| テストのファイル | 約 320〜414（数え方で違う。414 は `.test.*`・`.spec.*` を app・worker・e2e・scripts 全部で数えた値） | — |
| App.vue | 4,901 行（script 約 3,500・template 約 700・scoped style 約 700） | 構造の検査の記録 |
| 大きいファイル | `scripts/structure-baseline.json` の 33 件。App.vue・storeHandler.js 2,564・AxisAssignFocus.vue 2,370・InventoryTable.vue 1,888・useConfig.js 1,726・RoomDO.js 1,373 など | — |
| import の書き方 | 約 1,500 件。全部が拡張子つき（`./foo.js`） | grep |
| ソースのパスを名前で指す所 | 約 93〜110（数える範囲で違う。`.github` を含めると 110）。他に structure-baseline の 33 件 | grep |
| JSDoc | `@param` などが約 280 か所。`@typedef` は `shared/taskRights.js` だけ | grep |

道具: Vue 3・Vite 8（8.4.2）・Vitest 4・ESLint 10（flat config）・Wrangler 4・Node 24（CI）。

## 3. Claude と Codex で一致したこと

1. **検査を先に直す**。今の検査は拡張子 `.js`・`.vue` で対象を選んでいる。直さずに `.ts` を入れると、黙って検査の外に出る（§6）
2. **`.ts` は最初から `strict: true`**。移行中は `allowJs: true`・`checkJs: false`（残りの JS には型の診断を出さない）
3. **明示の `any` は原則禁止**。外からの入力は `unknown` で受け、今ある実行時の検証で絞る
4. **型の検査は build と別に回す**。Vite・wrangler は型を消すだけで、型の誤りでも build は通る
   - App: `vue-tsc --noEmit`
   - Worker: `wrangler types` で Env の型を作り、`tsc --noEmit`
   - shared: App・Worker の**両方**から検査する（片方の固有の型やグローバルに寄っていないか）
5. **型の検査は既存の job の中で1回ずつ**（通常の CI・develop の配信前・本番 Worker の候補）。新しい job やブラウザは増やさない
6. **ESLint は TS の parser と既存の規則の維持から**。型情報を使う lint（遅い）と推奨セット全体は入れない。
   既存の日付の規則（`bugPatterns`）と Worker の禁止事項が `.ts` にも効くことを確かめる
7. **Vitest・Playwright のテストは JS のまま**。設定もほぼそのまま
8. **App.vue は JS のまま分割する**。分けることと型を付けることを同じ差分に混ぜない。ルートの TS 化は薄くなってから
9. **最初に小さく試す**。shared の1モジュールと、App の composable・小さな SFC を1組。
   わざと型エラー・lint 違反・500行超過を入れて、検査が本当に止めることを確かめる
10. **CI の時間は試して測る**。両案の見積もり（Claude: +約1分、Codex: +8〜32秒）はどちらも未計測
11. **lockfile を変える作業（道具の追加）は Claude Code が行う**（D-065。Codex は version と lockfile を触らない）
12. **品質の測定は配点なしの参考値から**（D-072 の承認が要る）。ARCH-02・ARCH-03 は変えない

## 4. 論点ごとの案

「推し」は現時点で両 agent の議論を経た推し。分かれている所は「分岐」に両案を書いた。

| # | 論点 | 推し | 理由 | 捨てた案 | 分岐 |
|---|---|---|---|---|---|
| 1 | 範囲 | 新しい製品コードは TS。既存は**名前を決めた重要な境界**（§5 段階3）から移す。触ったついでには移さない | 効果の出る所から。緊急の修正に移行を抱き合わせない | 一度に全部／期限も終わりも無い「触ったら移す」 | — |
| 1b | 終わりの条件 | 重要な境界の型エラー0件・App.vue の分割の完了・残る JS の一覧（User 承認）で TS-001 を閉じる。全部の JS を0件にするのは別の判断 | storeHandler.js（2,564行）などは改名すると新しいファイル扱いで500行の上限に当たる。全件 TS 化は大きいファイルの分割と一緒に決める必要がある | 全 JS が0件になるまで閉じない（Claude 初案） | Codex は「試行後6週間で見直し」を置く。Claude は期限なしで、段階ごとに見直し。§12-1 |
| 2 | 厳しさ | §3-2・3 | — | 先に緩い TS を広げる／全 JS に `checkJs` | — |
| 2b | 例外の管理（`any`・`@ts-expect-error`） | — | — | — | **分岐**。Claude: `@typescript-eslint/ban-ts-comment` を「説明があれば許す」にして理由はコードに書き、数を記録して増やさない（帳面を持たない）。Codex: 1件ごとに理由・担当・見直し時期を作業記録に残す。§12-2 |
| 3 | 道具 | §3-4〜7。生成した Worker の型は commit し、`wrangler types --check` で古さを見る（Wrangler 4.173.1 に check があるのは確認済み） | 道具を増やさない | Vite の型検査 plugin・テストの一括改名 | — |
| 3b | import の書き方 | 試行で決める。候補は (a) 今の `./foo.js` のまま `.ts` を読ませる (b) `./foo.ts` と書く（`allowImportingTsExtensions`） | Vite 8.4.2 は読み込む側が JS でも `.js` → `.ts` を探す（`tryCleanFsResolve` の `isPossibleTsOutput` で確認）。(a) なら import を書き換えずに済むが、名前で探すと実ファイルと食い違う | — | Vitest・wrangler（esbuild）・Node（`scripts/` から読む所）・`vue-tsc` で動くかは未確認。§12-3 |
| 4 | 順番 | 検査を直す → 小さく試す → shared → App.vue の分割（並行して Worker の小さいモジュール）→ 重要な境界 → App.vue のルート | 依存の少ない方から型が広がる。分割と Worker は触るファイルが重ならない | shared → worker 全部 → composables 全部 → components 全部 の直列／4,901行のまま先に TS 化 | — |
| 5 | App.vue の目標 | 途中 800 行以下、最後 500 行以下（ルートは起動・依存の組み立て・上の層の描画だけ） | template だけで約700行あるので、500行には template の分割が要る | — | — |
| 5b | CSS | それを使う画面と一緒に移す。先にまとめて外へ出さない | まとめて出すと行数だけ減って分割が進んだように見える | `<style scoped src>` で先に700行を出す（Claude 初案） | — |
| 6 | 名前を指す所 | 検査を先に直し（§6）、実ファイルの改名と参照の更新は同じ commit。最初は `git mv` と検索で。負担が大きいと分かってから補助の script を足す | 道具を先に作らない | `.js` を一括置換／見つからない参照を黙って飛ばす／見つからないとき `.ts` を探す（ずれに気づけない） | — |
| 7 | 並行作業 | §8 | — | 全体の機能凍結／複数セッションで App.vue を同時に触る | 変更の単位。§12-4 |
| 8 | 品質の測定 | §9 | — | TS の割合の得点化／ARCH-02・03 の変更 | — |
| 9 | 範囲外 | §10 | — | TS 化を機に基盤や仕様も変える | — |

## 5. 段階の計画

| 段階 | 中身 | 完了の条件 | 確かめ方 | 戻し方 |
|---|---|---|---|---|
| 0a 検査 | §6 の検査を `.ts` に対応させる。古い版（本番の SHA）を読む検査は、その版のツリーから入口のファイルを探す | 製品の `.ts` が既存の検査から1つも抜けない | 一時的な入力で、500行超過・禁止の依存の向き・`.ts` にだけある API 呼び出し・Worker の禁止規則が検出されること。古い JS の Worker × 新しい TS の App、新しい TS の Worker × 古い JS の App の両方で経路の突き合わせが合うこと。候補が複数・見つからない・経路が0件は失敗にする | 製品の改名より前なので、この commit だけ戻せる |
| 0b 試行（branch） | `tsconfig`・devDeps（typescript・vue-tsc・typescript-eslint）・`typecheck` の script・`wrangler types`。shared の1モジュールと App の composable・小さな SFC を1組 TS に | わざと入れた型エラー・lint 違反を拾う。App の SFC・Vitest の JS テスト・wrangler のローカル実行が同じ shared を読める。import の書き方（§4-3b）が決まる | 関門すべて。型検査の実行時間と、配信までの経過時間を別々に3回ずつ測る。中央値で配信までが +30 秒を超えたら置き方を見直す | 試行のコードを先に、道具と設定を後に戻す |
| 0c develop へ | 最初の `.ts` を develop に入れる commit で、型の検査を関門に入れる | 通常の CI・develop の配信前・本番 Worker の候補の3か所で型の検査が走る | CI の結果と画面の SHA | `git revert` |
| A App.vue の分割（JS のまま） | §7 の順に1責務ずつ | 途中 800 行以下 → 最後 500 行以下 | 毎回 §7 の確かめること | 1責務の commit を戻す。後の commit が依存していれば branch で逆順に戻して確かめる |
| 1 shared | 9 ファイル | shared に `.js` が0件 | 関門すべて | `git revert`。shared の改名は両方の流れに響くので、入れる担当を1人に決める |
| 2 Worker | 小さいモジュールから。入口（`index.js`）・`constants.js`・RoomDO・storeHandler は後 | 段階3で名前を決めた境界まで | worker のテスト・E2E core・経路の突き合わせ（両向き）。本番に出るのは User の Production Backend のボタンを押したときだけ | 本番に出る前: コードを戻して候補を確かめ直す。出た後: revert の候補を User が本番の手順で出す。D1・DO の migration は含めない |
| 3 重要な境界 | 案: shared の全部／Worker の入口（経路と Env・Binding）と RoomDO のメッセージの型／App の API・同期・下書き（`useSync`・`useStore`・`useAuth`・下書きの保存）／App.vue の残り | 決めた範囲の型エラー0件 | 認証・店の分離・同期・記録の unit と E2E。古い本番 Worker × 候補の App を配信前に確かめる | 改名・型・参照を同じ単位で戻す。保存の形は変えないので、コードを戻せば戻る |
| 4 閉じる | 残る JS と例外の一覧を作り、User が承認 | §4-1b | 対象の SHA・command・対象ファイル数・例外の数・CI の時間を作業記録に | 測定の追加は別に戻せる形にする |

## 6. 改名の前に直す検査（確かめた場所）

関数名で書く（行番号はずれるため）。0a の担当は、ここに無い所も探して足すこと。

| 場所 | 今の作り | 直さないと |
|---|---|---|
| `scripts/check-structure.mjs` の `isSource`・`isTest`・ファイルの列挙 | `.js`・`.mjs`・`.vue` だけ | `.ts` が500行の上限と依存の向きの検査から外れる |
| `scripts/check-api-contract.mjs` の App 側の走査 | `.js`・`.vue` だけ | `.ts` の中の API 呼び出しを数えない |
| `scripts/check-api-contract.mjs` の `WORKER_ROUTER` と `--worker-ref`・`--app-ref` | `worker/src/index.js` 固定。`develop-preview.yml` は本番 Worker の SHA、`production-backend.yml` は本番の画面の SHA を読む | 改名すると古い版か新しい版のどちらかが読めない |
| `scripts/check-rules.mjs` の Worker のソースの列挙 | `.js` だけ | `.ts` が CREATE の検査から外れる |
| `scripts/health/cycles.mjs` の `resolveImport` | `.js`・`.mjs`・`.vue`・`index.js` を試す | `.ts` への依存を辿れず、循環を見落とす |
| `scripts/health/ledgers.mjs` | `worker/src/index.js`・`RoomDO.js` を名前で読む | 改名で落ちる（気づける） |
| `scripts/check-docs-links.mjs` の定数の照合 | `worker/src/constants.js` を JS の data URL として実行 | TS の書き方を実行できない。`constants` の改名は最後に置くか、読み方を変える |
| `scripts/check-docs-links.mjs` の主要ファイル一覧 | AGENTS.md の一覧の実在を見る | 改名で落ちる（気づける） |
| `worker/eslint.config.mjs`・`shared/eslint.config.mjs` | `files: ['**/*.js']` | `.ts` が lint されない |
| `app/eslint.config.mjs` | `files: ['**/*.{js,vue}']`（日付の規則 `bugPatterns` も `src/**/*.{js,vue}`） | `.ts` が lint と日付の規則から外れる |
| `worker/wrangler.toml` の `main` | `src/index.js` | 入口の改名で build が落ちる（気づける） |
| `app/vitest.config.js` の include、Worker のカバレッジの対象 | `.test.js` | テストは JS のままなら影響なし。カバレッジの対象は `.ts` を足す |
| `quality/*.json`（authz-cases・data-cases・core-files・must-rules）・`structure-baseline.json`・docs の `covers`・AGENTS.md | パスを名前で持つ | authz-cases の多くはテストのファイルを指すので影響は小さい。`covers` は改名で「古い候補」に出る。`reviewed` は**文書をコードと突き合わせてから**今日にする（改名しただけで機械的に上げない） |

注意: `check-docs-links.mjs` で無いファイルを飛ばしているのは**定数の照合で文書を読む所**で、ソースの改名を見つける所ではない（Claude 初案の誤り）。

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

1責務を1 commit。動かすのは目安 200〜400 行。新しいファイルは500行まで。関数の名前は変えない。
基準値は毎回 `node scripts/check-structure.mjs --update` で下げ、同じ commit に入れる。App.vue の行数を作業記録に残す（ARCH-03 は合計なので）。

### 毎回確かめること

- `cd app && npm run build`・`npm run test:gate`・`npm run test:ui`（`App.*.test.js` が App を直接試している。分けても緑を保つ）
- `cd e2e && npm run test:gate`・`npm run shots`（`e2e/.shots/*.png` と `summary.md`）
- `node scripts/check-structure.mjs`・`node scripts/check-rules.mjs`。docs を触ったら `node scripts/check-docs-links.mjs`
- 移した責務の操作を手で: 画面の行き来なら戻る・再読み込み・閉じる／下書きならセッションの切り替え・再読み込み後の復旧／同期なら2端末で参加・再接続・確定後の反映
- 移した所の `ref` の持ち主・`watch` の順番・登録と解除の対・初期化の時・CSS の効き方（`scoped`・子の root・`:deep()`・スマホとデスクトップ）

### 未確認

- 下書き・復旧・ルームの切り替えを確かめる E2E が関門に入っているか。無ければ、段階A の 7・8 の前に core の E2E を1本足すか（§12-6）

## 8. 並行作業

- 担当を3つに分ける
  - **土台**（0a・0b・0c、CI・全体の glob・共用の設定・lockfile）: Claude Code 1人
  - **App.vue**（段階A と、そこから切り出すファイル・structure-baseline の App.vue の行）: 1人に固定
  - **Worker の独立した所**（段階2）: 別の担当でよい
- shared の改名・共有の約束（メッセージの型）・lockfile に触れる変更は、1つずつ順に入れる
- App.vue に触れる機能の追加: 分割している責務に触れるものは待ち行列に入れる。新しい component・composable として作っておき、つなぎ込みは App.vue の担当に頼む。緊急の修正は先に通し、分割の側が合わせる
- task-list には段階ごとに行を作る（例: TS-001 の下に 0a〜4、REF-001 の App.vue の部分を段階A へ移す）。REF-001 の担当範囲は着手のときに整理する
- HEALTH-001（採点）・DEP-001（依存の更新）と触る所が重なる。依存と採点の編集はそれぞれの担当と時期を合わせる

## 9. 品質の測定（承認待ちの案。D-072）

- 型エラー0件: 配信前の**条件**にする（関門）。採点の項目にはしない案
- TS の割合: App・Worker・shared ごとに「型検査の対象の TS ファイル数 ÷ 製品のソースのファイル数」。`.vue` は TS の script を持ち検査の対象のものを数える。テスト・生成した型・スタイルは除く。月1回、**配点なし**の参考値。CI で回した結果を使い回す
- 例外の数（`any`・`@ts-expect-error`）: 試行の後で決める（§4-2b）
- App.vue の行数: 作業記録に残す（ARCH-03 は大きいファイルの合計で、App.vue 単独ではない）

## 10. 範囲の外

- API・WebSocket・保存の形・D1/DO の migration・認可と同期の仕様・画面のデザインと動き
- テスト・E2E・`scripts/` の TS 化
- 型情報を使う lint・実行時の型の検証の道具（zod など）・D1 の型を作る道具・状態管理の道具・import の別名
- App.vue 以外の大きいファイルの分割（REF-001 の残り）。全件の TS 化はそれと一緒に別に決める
- 依存の版の更新（DEP-001）
- 本番 Worker への反映・顧客データの操作・有料の道具

## 11. User が決めること（はい／いいえ）

| # | 問い | 推し |
|---|---|---|
| 1 | AGENTS.md の「TypeScript は不使用」をやめ、新しい製品コードは strict な TS で書き、既存は重要な境界から段階的に移しますか | はい（両 agent） |
| 2 | 全部の JS を TS にすることは今回の目標にせず、重要な境界と App.vue の分割の完了で TS-001 を閉じますか | はい（両 agent） |
| 3 | 小さく試した後、最初の `.ts` を develop に入れる commit で、型の検査を関門に入れますか | はい（両 agent） |
| 4 | App.vue の目標を、途中 800 行以下・最後 500 行以下にしますか | はい（両 agent） |
| 5 | 型の検査の結果と TS の割合を、配点なしの参考値として足しますか（D-072） | はい（両 agent） |
| 6 | 分割は1責務ずつ develop へ直接 push し、危ない回（起動・同期・棚卸の流れ・shared の改名）だけ branch で確かめてから入れますか | Claude: はい／Codex: いいえ（全部 PR）。§12-4 |
| 7 | 例外（`any`・`@ts-expect-error`）は、コードに理由を書かせて数だけ記録しますか | Claude: はい／Codex: いいえ（1件ずつ記録）。§4-2b |

## 12. 未決（各 agent が詰める）

1. **見直しの時点**: 試行の後の見直しを「6週間」と期限で置くか、段階ごとに置くか
2. **例外の管理**: §4-2b。lint の規則だけで足りるか。推論で入る `any`（JS から読んだ値）は数に出ないので、境界の入出力の型をどうレビューするか
3. **import の書き方**: §4-3b。Vitest・wrangler（esbuild）・Node・`vue-tsc` で (a) が動くか。動くなら書き換えの量が大きく減る
4. **変更の単位**: develop への直接 push と branch→統合のどちらを通常にするか。develop への push は配信前の関門を通る（D-069）。branch を挟むと CI が2回走るが、関門の外の `ui-tests` も回る
5. **重要な境界の名前**: §5 段階3 の案で足りるか。足す・削るもの
6. **棚卸の流れの守り**: 下書き・復旧・ルームの切り替えの E2E が関門にあるか。無ければ足すか
7. **`constants.js` の読み方**: TS にするなら `check-docs-links.mjs` の読み方をどう変えるか（JS のまま残す案もある）
8. **作業量の見積もり**: 試行の実測から出し直す。初案は Claude が全件で40〜60セッション、Codex が重点移行で12〜24人日（範囲も単位も違う）
9. **CI の時間**: 試行で測る。予算は配信までの増分の中央値 +30 秒

## 13. 文案（承認の後に入れる）

### AGENTS.md の技術スタック（「型なし」の行と置き換え）

> - 型は TypeScript へ段階的に移している（→ D-073）。新しい製品コードは `.ts`／`<script setup lang="ts">` で、`strict`。
>   既存の JS は決めた順にだけ移し、ついでには移さない。テスト・E2E・`scripts/` は JS のまま。
>   移行中は `allowJs: true`・`checkJs: false`。外からの入力は `unknown` で受け、今ある検証で絞る。明示の `any` は使わない
>   （例外の扱いは D-073）。型の検査（`npm run typecheck`）は関門。build は型を見ない

### AGENTS.md のコミット前の検証（1行足す）

> - TS を触ったら: `npm run typecheck`（App は `vue-tsc --noEmit`、Worker と shared は `wrangler types` の型で `tsc --noEmit`）。
>   ソースを改名するときは、検査・実行の設定・台帳・現行の文書が指すパスを同じ commit で直す

### docs/quality-foundation/decisions/D-073.md（番号は採用のときに決める）

> D-073 — TypeScript の段階導入と App.vue の責務分割
>
> 2026-12-12 の調査で、App.vue は 4,901 行あり、起動・画面の行き来・入力・下書きの保存・同期の受け口・描画を持っていた。
> 新しい製品コードに strict な TypeScript を入れ、既存の JS は重要な境界から責務ごとに移す。
> 最初に `.ts` を既存の検査の対象に加え、本番の古い版との経路の突き合わせを保つ。小さく試して型の検査と CI の時間を確かめる。
> App.vue は JS のまま1回1責務で分け、残ったルートを TS にする。どの差分も保存の形・通信の約束・利用者の操作を変えず、配信前の関門を通す。
> 完了の条件は、App.vue の分割（500行以下）、決めた重要な境界の型エラー0件、残る JS の一覧の承認。全件の TS 化は別に決める。
> 品質の測定の追加は D-072 に沿って別に承認する。
> 捨てた案: 一度に全部を移す／JSDoc だけで済ませる／先に緩い TS を広げる／全 JS に `checkJs`。

## 14. 経緯

- 2026-12-12 Claude Code の初案 → Codex の案 → 互いの案のレビューを2回。この文書はその結果をまとめたもの
- Claude 初案の誤りで直したもの: 直す検査を5か所としていた（§6 のとおりもっと多い）／Vite は JS からは `.js` → `.ts` を読み替えないとしていた（読み替える）／
  `check-docs-links.mjs` の無いファイルを飛ばす所を、改名を見落とす穴としていた（定数の照合の所だった）／全 JS 0件を終わりにしていた（大きいファイルの500行上限とぶつかる）
