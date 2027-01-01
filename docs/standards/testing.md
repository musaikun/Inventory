---
summary: テストの決まり。関門は芯のテストと画面の最小確認だけ（D-069）
status: 規範
covers:
  - .github/workflows/ci.yml
  - .github/workflows/develop-preview.yml
  - .github/workflows/ui-nightly.yml
reviewed: 2026-12-31
---

# テストの基準

| Field | Value |
|---|---|
| 状態 | 採用（User 2026-12-06 → [D-069](../quality-foundation/decisions/D-069.md)） |
| 適用 | 新しく書く・直すテストと CI。既存のテストは遡って書き直さない（違反は task に積む） |
| 位置づけ | 開発基準（`docs/standards/`）の最初の章。2章目は [Cloudflare の基準](cloudflare.md)。ほかの章は [STD-001](../quality-foundation/task-list.md) で User 判断待ち |
| 出典 | Testing Library の Guiding Principles、Playwright Best Practices、Vitest の文書（確認日は下の表）。Pantops 独自の判断は「独自」と書く |

## 目的

develop の画面は本番として使っている。CI は本番へ出す前の関門そのもの。
関門は「本番で壊れると困るもの」を確実に止め、「変わり続ける画面の細部」では止まらないようにする。

2026-12-05、画面の細部のテストが不安定に落ちて画面の deploy だけが止まり、そのあいだに Worker から
申し送りの経路を消した。本番の申し送りが壊れた（[調査](../quality-foundation/standards-gap-2026-12-06.md) §2）。
この基準はその再発を防ぐ。

## 関門に入れるもの（MUST）

本番へ出す workflow（`develop-preview.yml`・`production-backend.yml`）と `ci.yml` は、次だけで止める。

| 種類 | どこ | 何を守るか |
|---|---|---|
| 芯の unit | `worker` の全テスト、`app` の `npm run test:gate`（`src/components/**` と `src/App.*.test.js` 以外） | データの整合性・CRUD、権限、計算、取込、同期の組み立て、記録 |
| 芯の E2E | `e2e/tests/core/`（画面を通さず HTTP・WebSocket で Worker を叩く） | 認証・トークン、他の店のデータが見えないこと、同期のやりとり、記録の封、変更の記録、書き出し、時計 |
| 画面の最小確認 | `e2e/tests/smoke.spec.js`（2本） | 起動する、登録→棚卸を数えて完了→別の端末でログインできる |
| 名前の定義漏れ | ESLint の `no-undef` だけ（`app/eslint.config.mjs`・`worker/eslint.config.mjs`・`shared/eslint.config.mjs`。shared は worker の lint から回る）。`app` の `test:gate`・`worker` の `npm test` の先頭で回る（User 2026-12-06） | 掃除で消した import の名前がまだ使われていて、画面は開けても押すと止まる（TEST-003 の再読み込みの不具合） |
| 型の書き換えと `any` | ESLint の `@typescript-eslint/consistent-type-assertions`（`as`・`<T>x`。`as const` は可）と `no-explicit-any`（`shared/bugPatterns.mjs` の `typeRules`。3つの設定が読む）。製品の `.ts`・`<script lang="ts">` だけ。上と同じ lint で回る（User 2026-12-24） | 確かめていない値を `as` で思い込みの型にし、型の検査が誤りを見逃す。`isRecord` などの確かめる関数で絞る |
| 推奨の規則（CODE-02） | ESLint 本体の recommended と vue の recommended（見た目だけの規則は除く）を製品のコードでエラーにする（`shared/bugPatterns.mjs` の `recommendedRules`・`vueRecommendedRules`・`tsRecommendedRules`。3つの設定が読む）。使わない引数は `_` で始める。わざと外すところは理由を書いて `eslint-disable-next-line`。関数の大きさの4規則（80 行・複雑さ 20・入れ子 4 段・引数 5 個。`sizeRules`）も 2026-12-29 に 0 件にしてエラーにした。上と同じ lint で回る（User 2026-12-28・「残りも0にしよう」2026-12-29） | 使っていない変数・import、理由の無い空の catch、意味の無い初期値など。警告のまま放っておくと 2週間で 800件まで増え、不具合の兆しが埋もれた |
| 過去の不具合の型（CODE-03） | ESLint の `no-restricted-syntax`（`shared/bugPatterns.mjs`。3つの設定が読む）。製品のコードだけ（テストは対象外）。上と同じ lint で回る（User 2026-12-11） | 日付を `toISOString().slice(0, 10)` で作ると UTC になり、日本時間 0:00〜9:00 の記録が前日になる。どの暦の日付かを `localDateKey`・`utcDateKey`・`jstDateKey`（`shared/dateKey.ts`）で選ぶ |
| 型の誤り（TS-001 段階0c） | `npm run typecheck`（`app`: 画面と Web Worker、`worker`: 生成した型の古さ・Cloudflare Worker・shared）。`.ts` と `<script lang="ts">` だけを見る（tsconfig は `allowJs` を持たず、JS は読まない）。関門の別の手順で回る | 検証していない値・違う形のメッセージを渡す、Worker で DOM の名前を使う、binding を取り違える |
| 画面とサーバーの約束 | `scripts/check-api-contract.mjs`（Worker のテストでも同じ作業ツリーを1回突き合わせる） | 本番に出ている画面が呼ぶ経路を、Worker から先に消さない。新しい画面が呼ぶ経路が本番 Worker に無いうちは画面を出さない |
| 決まり | `scripts/check-rules.mjs`・Worker の lint（`no-restricted-properties`） | lint・テストで見ていない決まり（version・docs の先頭・commit・wrangler.toml・CREATE・関門の E2E の waitForTimeout）と、Worker の Math.random・passThroughOnException。一覧と強制の割合は `quality/must-rules.json`（HARN-02） |
| コードの形 | `scripts/check-structure.mjs` | 新しいファイルは500行まで、記録済みの大きなファイルは増やさない、shared・app・worker の依存の向き（HARN-001） |
| 画面を撮って見る | `cd e2e && npm run shots`（`e2e/shots/screens.spec.js`・関門ではない） | ローカルの Worker とアプリで主要な画面（ログイン・ホーム2面・品目・品目の中身・業務・スタッフ・レポート・設定・履歴・非表示）を撮り `e2e/.shots/` へ。画面を開いたときの例外で落ち、console.error は summary.md に出す。axe（WCAG 2.1 A・AA）の違反を `.shots/axe.json` に残す（落とさない。UX-01 で数える）。画面を変えた AI は撮って見てから push する（HARN-001） |
| 週1の測定 | `quality-weekly.yml`（関門ではない） | WebKit の smoke（`playwright.webkit.config.js`）・Lighthouse と同期の往復時間（`playwright.perf.config.js`・`e2e/perf/`）・芯の分岐カバレッジ（`node scripts/health/weekly.mjs coverage`）。手元でも同じ command で回せる（WebKit は `npx playwright install webkit` が要る） |
| docs の検査 | `scripts/check-docs-links.mjs` | リンク切れ・主要ファイル一覧の実在。文書の鮮度（`scripts/status.mjs --check`）は `ci.yml` で警告だけ出し、止めない |

芯のテストで必ず確かめる観点（新しい API・テーブル・同期のメッセージを足したら、該当するものを足す）:

1. **データの整合性・CRUD**: 作る・読む・直す・消す。途中で失敗しても半端に残らない。同じ送信を2回しても二重にならない
2. **セキュリティ・権限**: 認証、トークン、別の店で 404/403、スタッフの権限（金額を見られない人に見せない）
3. **同期・同時編集**: 2台で同時に触っても合わさる。切れて戻っても失われない
4. **記録の信頼性**: 変更の記録は追記だけ。記録の封が壊れない
5. **画面とサーバーの約束**: 上の表
6. **migration**: 空の DB にも、ひとつ前の版の DB にも、全部を順に当てられる
7. **計算**: 理論在庫・在庫金額・前回比・単位の換算・帳票
8. **取込**: CSV・Excel・PDF で品目名や数字が黙って変わらない
9. **日付・時刻**: 日付の変わり目、日本時間と UTC
10. **アカウント削除**: 消すべきものが全部消える

## でたらめ操作テスト（棚卸の同期）

人が思いつかない順番の不具合を拾う。本物の画面側の同期の部品（`useSync`・`useInventory` など）と本物の `RoomDO` を束ね、
仮想の端末（オーナー・スタッフ・ゲスト）・時計・回線の上で、乱数の順の操作（入れる・足す・消す・切断・気づかない途絶・再読み込み・2つ目のタブ・競合の解決・ルームの休止）を流す。
落ち着いたときに3つだけ見る: **揃う**（全員の画面とルームが同じ）・**消えない**（見た上で直された古い数へ戻らない）・**居る**（誰もルームから外れたままにならない）。

- 関門: `app/src/composables/stocktakeFuzz.test.js`。今守れている範囲（`GUARDED`）を決まった種で流す（約5秒）。前に崩れていた手順（`FIXED`）も毎回確かめる。毎晩 `ui-nightly.yml` が新しい種で流す
- 調べる: `node scripts/fuzz-stocktake.mjs`（何でもあり）。崩れた決まりごとに一番短い手順を出す。種が同じなら結果も同じ
- 今は崩れる手順は `scripts/fuzz/stocktake.mjs` の `KNOWN`（→ [SYNC-006](../quality-foundation/tasks/SYNC-006.md)）。直すとテストが落ちて知らせるので、`KNOWN` から外して `GUARDED` の範囲を広げる
- 画面の手順（入れる・戻る・競合を解決する）は `scripts/fuzz/client.mjs` に写してある。`useBoot`・`useSessionStart`・`useQuantityConfirm`・`useRoomNotices` の手順を変えたら合わせる
- 見ていないもの: D1 への保存と復旧・発注・備考・印・チャット・時計のずれ・画面の見た目。崩れが見つかったら、本物のブラウザでも起きるかを確かめてから直す

## 関門の外に置くもの（MUST）

- **画面に基づくテスト**（`app` の `src/components/**`・`src/App.*.test.js`、`e2e/tests/` の core と smoke 以外）は、
  push では回さず、`ui-nightly.yml` が毎晩 develop で回す。何も止めない（独自・D-077）。
  画面を変えた session は push の前に手元で `cd app && npm run test:ui` を回す
- 落ちたら放置しない。その画面が変わったならテストを消す、変わっていないなら直す、のどちらかを決めて task に書く
- 機能が確定した画面は、User の判断で smoke（関門）へ移してよい

## 書き方（MUST）

- **時刻を固定する**。「今日」「今」に依存する期待値を書かない（`vi.useFakeTimers()` / `vi.setSystemTime()`、
  E2E は `timezoneId: 'Asia/Tokyo'` を前提に日付を計算する）
- **ブラウザの機能（DOM・localStorage など）を使わないテストは、先頭に `// @vitest-environment node` を書く**。
  App の既定は jsdom で、その用意がテストの時間の大半を占める（芯の unit で 60秒 → 29秒）。ブラウザの有無で分かれるコード（`typeof window` など）を確かめるテストには付けない
- **上限・件数の確認で巨大なデータを作らない**。上限の値を差し替えて小さいデータで確かめる
  （例: `app/src/composables/useConfig.sizeGuard.test.js`）。1本 1 秒を目安にする
- **画面のテストで押す前に、自分で時間を空けなくてよい**。Vue は描いたのと同じミリ秒の click を無視することがあり、
  押す前に時計を1ミリ秒進める処理を全部のテストに当てている（`app/src/test-stubs/clickClock.js`。lessons 2026-12-24）
- **E2E は画面の状態で待つ**。固定の `waitForTimeout` を使わない（Playwright Best Practices）
- **ユーザーに見えるもので探す**。文言・role・label で探し、CSS の class や DOM の形に頼らない
  （Testing Library Guiding Principles）
- **直したテストは、直す前に落ちることを確かめる**（壊した版で1回落とす）
- 機能を消したら、そのテストも同じ commit で消す

## 運用（MUST）

- **push したら CI の結果を確かめてから session を終える**。関門が赤なら、新しい作業より先に直す（赤の上に積まない）
- **不安定なテスト**（同じ commit で通ったり落ちたりする）は、見つけた日に直すか、task ID を付けて隔離する
- 経路（API）や table を消すときは、**それを呼ばない画面が本番に出ているのを確かめてから**。
  `production-backend.yml` は本番の画面との突き合わせで止まる
- Worker を本番へ出したら、同じ commit の画面が続けて出る（`production-backend.yml` が `develop-preview.yml` を起動する）

## 推奨（SHOULD）

- 新しい API は `e2e/tests/core/` に1本足す（画面を通さない）
- 新しい芯のテストは、守る約束をコードで一度壊して落ちることを確かめる（壊しても通るテストは何も守っていない → [lessons](../lessons.md)）
- E2E は毎回まっさらなローカル D1（Miniflare）に全 migration を当てる。登録の回数制限は `helpers.resetRegisterLimit` がローカルの分だけ消す。オーナーが入り直すと他の端末のトークンは無効になるので、「同時に2台」はスタッフで作る
- 純粋な計算・変換は関数に切り出して unit で確かめる（画面のテストで確かめない）
- CI でブラウザを入れる step が時間切れ（8分）で落ちたら、テストの失敗ではないので re-run する（apt の取得元の遅れ → [lessons](../lessons.md)）
- 手元（Windows）で E2E が動かないときは CI を正とする（`check-docs-links.mjs` と E2E の起動は Windows 非対応・STD-001 §3-J）

## 禁止

- 関門のテストを、落ちるからという理由だけで外す（外すなら task ID と理由を書く）
- 実行していないテストを「通った」と書く

## 確かめ方

| 何を | コマンド |
|---|---|
| 関門の unit | `cd worker && npm test`、`cd app && npm run test:gate`（どちらも先に lint（`no-undef`・推奨の規則・過去の不具合の型）を回す。lint だけなら `npm run lint`） |
| 関門の型 | `cd app && npm run typecheck`、`cd worker && npm run typecheck` |
| 認可・データの台帳 | CI では Worker の `npm test` の結果を `node scripts/check-ledgers.mjs <結果>` で照らす（台帳に書いたテストが実在して通るか。手元は `npx vitest run --reporter=json --outputFile.json=<file>` の後に同じコマンド） |
| 関門の E2E | `cd e2e && npm run test:gate`（本番と同じ `CONFIG_SPLIT=dual` で回し、続けて `test:split` が容量のテストだけを `on` で回す） |
| 画面のテスト | `cd app && npm run test:ui`、`cd e2e && E2E_UI_ONLY=1 npx playwright test` |
| 画面とサーバーの約束 | `node scripts/check-api-contract.mjs`（`--app-ref <sha>` / `--worker-ref <sha>` で本番の版と比べる） |

## 例外

User が個別に認めたもの（例: 画面の確認が本番の約束そのものになっている機能）は、smoke に足して関門に入れてよい。
足したら D 番号を残す。

## 出典

| 資料 | 版 | 確認日 | 使った所 |
|---|---|---|---|
| Testing Library — Guiding Principles（https://testing-library.com/docs/guiding-principles/） | 公開中の版 | 未確認（学習済みの知識。次回の見直しで原文を確かめる） | 見えるもので探す |
| Playwright — Best Practices（https://playwright.dev/docs/best-practices） | 1.63（`e2e/package.json`） | 未確認（同上） | 状態で待つ・利用者に見えるもので探す |
| Vitest — Mocking / Timers（https://vitest.dev/guide/） | 4.1（`app/package.json`） | 未確認（同上） | 時刻の固定・モジュールの差し替え |

見直し: 四半期ごと、または Playwright・Vitest の major を上げるとき。
