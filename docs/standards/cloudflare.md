---
summary: Worker・DO・D1 を書くときの決まり（Cloudflare 公式から選んだもの）
status: 規範
covers:
  - worker/wrangler.toml
reviewed: 2026-12-12
---

# Cloudflare の基準（Workers・Durable Objects・D1）

| Field | Value |
|---|---|
| 状態 | 採用（User 2026-12-08「進めて」） |
| 適用 | `worker/` の新しく書く・直すコードと `worker/wrangler.toml`。既存のずれは [CF-001](../quality-foundation/tasks/CF-001.md) に積む（遡って一度に直さない） |
| 位置づけ | 開発基準（`docs/standards/`）の2章目。1章目は [テストの基準](testing.md) |
| 出典 | Cloudflare の公式文書（下の「出典」）。Pantops 独自の判断は「独自」と書く |

## 目的

Pantops のサーバーは全部 Cloudflare（Workers・Durable Objects・D1・Pages）。Cloudflare が出しているベストプラクティスを、
このアプリに当てはまるものだけ選んで決まりにする。迷ったら出典の原文を正とする（この文書は要約）。

## Workers（MUST）

| # | 決まり | 理由（出典の要約） | 今（2026-12-08） |
|---|---|---|---|
| W1 | `compatibility_date` を定期的に今日の日付へ上げる（四半期ごと目安・独自）。上げるときは compatibility flags の変更点を読み、E2E を通す | 新しい API・修正は新しい日付でしか入らない。文書は今の動作しか書かない | ✗ `2025-01-01`（CF-001） |
| W2 | `nodejs_compat` を付ける | Node の組み込みに頼るライブラリが動く | ✓ |
| W3 | 秘密の値は `wrangler secret put`。`wrangler.toml` とコードに書かない。秘密でない設定は `[vars]` | 漏れ・履歴に残る | ✓ |
| W4 | 本文を丸ごと読む API（JSON）は、読む前に大きさの上限を決める | 128MB のメモリ上限で落ちる。読みたくない量を読まない | ✓ 入口の `guardBody`（`bodyLimit.js`・SEC-05）が全経路で上限まで読んで超えたら 413 |
| W5 | 応答に関わる Promise は `await`。応答の後でよい処理だけ `ctx.waitUntil()`（30秒以内）。`ctx` を分割代入しない | 待たない Promise は途中で捨てられ、エラーも消える | ✓（目で確認。JS では lint で機械的に見られない） |
| W6 | リクエストごとの状態をモジュールの変数に置かない | isolate は使い回され、別のリクエストへ漏れる | ✓ 例外あり（下の「例外」） |
| W7 | 他の Cloudflare 製品は binding で呼ぶ（REST API を使わない） | 同じプロセスの中で呼べる・認証が要らない | ✓ |
| W8 | 本番前にログとトレースを有効にする。ログは JSON で構造化し、エラーは `console.error`、警告は `console.warn` | 後から調べられない | ✓（`[observability]`・`securityLog.js`） |
| W9 | 識別子は `crypto.randomUUID()`、乱数は `crypto.getRandomValues()`。`Math.random()` を使わない | 暗号として安全でない | ✓ `crypto.randomUUID()`（0.284.6・本番は 2026-12-08 から） |
| W10 | 秘密の値（トークン・ハッシュ）を比べるときは時間が一定の比較を使う（`worker/src/safeCompare.js`） | 比べる時間の差から値を推測される | ✓ `safeCompare.js` の `safeEqualText`（0.284.6・本番は 2026-12-08 から） |
| W11 | `passThroughOnException()` を使わない。`try...catch` と構造化した応答で扱う | 失敗を隠し、開いたまま通す | ✓ |

## Durable Objects（MUST）

| # | 決まり | 理由（出典の要約） | 今 |
|---|---|---|---|
| D1 | 調整の単位（店・ルーム）ごとに1つ。全体で1つの DO を作らない。名前から決まる ID（`idFromName` / `getByName`）で引く | 1つに集めると詰まる。同じ相手に必ず届く | ✓ `room:<店>`・`feed:<店>` |
| D2 | 新しい DO は SQLite（`new_sqlite_classes`） | 推奨の保存先 | ✓ |
| D3 | 大事な状態は先に保存してから、メモリの写しを直す。メモリの状態は消えるものとして扱う | 休止・例外で消える | △ 在庫・参加者は保存している。ゲストの「品目を足して」の依頼（`_itemAddRequests`）だけメモリにあり、休止で消える（CF-001） |
| D4 | `blockConcurrencyWhile()` は初期化だけ。I/O を中に入れない | 毎回使うと秒あたり約200件まで落ちる | ✓（使っていない） |
| D5 | WebSocket は Hibernation API（`acceptWebSocket`）。接続ごとの状態は `serializeAttachment()` | 休んでいる間は課金されず、接続も切れない | ✓ |
| D6 | `webSocketClose` では `ws.close()` で返す（互換日 2026-04-07 より前は必須） | 返さないと 1006（異常切断）になる | ✓ `wsClose.js` の `replyClose`（0.284.6・本番は 2026-12-08 から） |
| D7 | 生存確認（ping）は自動応答（`setWebSocketAutoResponse`）で返し、DO を起こさない | 起きるたびに課金される | ✓（RoomDO は 0.283.0 から・StoreFeedDO） |
| D8 | alarm は何度動いても同じ結果になるように書く。予定は保存してから `setAlarm()` | 2回動くことがある | ✓（RoomDO の alarm は接続を閉じて全部消すだけ） |
| D9 | 互換日 2026-02-24 より前は、`deleteAll()` の前に `deleteAlarm()` | 古い日付では alarm が残る | △ 一部で先に消していない（害は無い: 残った alarm は空の DO を消すだけ） |

## D1（MUST）

| # | 決まり | 理由（出典の要約） | 今 |
|---|---|---|---|
| Q1 | 値は必ず `prepare().bind()` で渡す。SQL の文字列に値を埋め込まない（表の名前・`?` の並び・定数は可） | SQL インジェクション | ✓ |
| Q2 | 「読んでから書く」を2回に分けない。条件付きの `UPDATE ... WHERE ... RETURNING` か `batch()` で1回にする | D1 には対話的なトランザクションが無く、間に他の書き込みが入る | ✓（DATA-001 で直した） |
| Q3 | 再送される書き込みは二重にならない形にする（一意のキー＋`INSERT ... ON CONFLICT DO NOTHING`） | 時間切れでも書けていることがある | ✓（棚卸の完了・明細） |
| Q4 | よく絞り込む列に索引を張り、`EXPLAIN QUERY PLAN` で `SEARCH ... USING INDEX` を確かめる。`LIKE '%語%'` を使わない | 課金は読んだ行の数。全部を読むと遅く高い | △ 主な読み方を `EXPLAIN` で確かめていない（CF-001） |
| Q5 | 表の形を変えるのは migration だけ（リクエストの中で `CREATE` しない） | 毎回走る | ✓ |

## 機械で見ているもの

W2・W8・D2・Q5 は `scripts/check-rules.mjs`、W9・W11 は Worker の lint（`no-restricted-properties`）、W4 は `bodyLimit.sqlite.test.js` が関門で見る。
W1（互換日が古い・CF-001）・W3（gitleaks は日次の測定だけ）・Q1（SQL の断片を埋める所と値を lint で分けられない）は関門の外。一覧は `quality/must-rules.json`（HARN-02）

## 例外（独自）

- **モジュールの変数**（W6）: `configStore.js` の `_mode`、`storeHandler.js` の `_debugErrors` は env から決まる値で、どのリクエストでも同じ。
  `_writeIdCol` は D1 の列の有無の記憶（表の形が変わらない限り同じ）。どれもリクエストごとの値ではないので許す
- **テストの仕方**: 出典は `@cloudflare/vitest-plugin`（Workers の実行環境の中で回す）を勧める。Pantops は Node の SQLite で D1 を模した unit と、
  Miniflare の実 Worker に当てる E2E の芯（`e2e/tests/core/`）で確かめている（[テストの基準](testing.md)）。今は変えない
- **Pages**: 出典は新しい作品に Workers Static Assets を勧める。Pantops の画面は Pages のままでよい（既存は動き続ける）

## 推奨（SHOULD）

- DO を呼ぶときは `fetch()` より RPC（互換日 2024-04-03 以降）。作り直すときに寄せる
- `upload_source_maps = true`（エラーの行が元のファイルで出る）。0.284.6 で入れた
- 1つの WebSocket で小さなメッセージを大量に送らない（まとめる）
- D1 の `meta.rows_read` を見て、返した行より読んだ行が大きく多い読み方を直す

## 道具（Wrangler と cf）

独自（User 2026-12-09 承認 → CF-002〜CF-004。調査は [cf 1.0 の調査](../research/cloudflare-cli-1.0.md)）。

- build・dev・deploy・secret・Pages・E2E は **Wrangler 4**。版は `worker/package-lock.json` が正で、CI の wrangler-action も同じ版を使う
- **cf（Cloudflare CLI）は調べるときだけ使う**。リポジトリの依存にも CI にも入れない。`npx -y cf@1 <command>` で使う
  - `cf docs search "<問い>"` — 最新の公式 docs をランク付きの JSON で返す（ログイン不要）。答えを記憶で書かない
  - `cf cli search "<やりたいこと>"` — コマンドを推測で書かない（ログイン不要）
  - アカウントを読むもの（`cf d1 insights queries`・`cf d1 insights recommendations`・`cf observability tail` など）は、
    User の手元で読み取り専用のトークンを使う。セッションへ本番のトークンを渡さない
- **使わないもの**
  - `cf migrate`・`cf dev`・`cf build`・`cf deploy`（設定を `cloudflare.config.ts` へ移すことになる → CF-004 で保留）
  - `cf d1 migrations apply`・`wrangler d1 migrations apply`。Pantops は標準の履歴表（`d1_migrations`）を使わない
    sentinel 方式で、当てると全部を当て直そうとする。migration は `scripts/migrate.sh`

## 確かめ方

| 何を | どうやって |
|---|---|
| 互換日・flags | `worker/wrangler.toml`。上げたら E2E（`cd e2e && npm run test:gate` と画面の E2E） |
| 本文の上限 | `grep -n "request.json()" worker/src/*.js` で直接読んでいる所 |
| 秘密の比較 | `grep -nE "(token|hash|Token|Hash) *===" worker/src/*.js` |
| 索引 | `npx wrangler d1 execute inventory-store --local --command "EXPLAIN QUERY PLAN ..."`。本番の提案は `npx -y cf@1 d1 insights recommendations`（User の手元・読み取り用トークン） |
| 公式の今の書き方 | `npx -y cf@1 docs search "<問い>"` |

## 出典

| 資料 | 版（ページの更新日） | 確認日 | 使った所 |
|---|---|---|---|
| [Workers Best Practices](https://developers.cloudflare.com/workers/best-practices/workers-best-practices/) | 2026-11-28 | 2026-12-08 | W1〜W11・推奨 |
| [Compatibility dates](https://developers.cloudflare.com/workers/configuration/compatibility-dates/) | 2026-04-23 | 2026-12-08 | W1 |
| [Rules of Durable Objects](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/) | 2026-11-28（未確認） | 2026-12-08 | D1〜D9（後半は取得した要約から。次回の見直しで原文を確かめる） |
| [Durable Objects — Use WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) | 2026-11-18 | 2026-12-08 | D5〜D7 |
| [D1 — Query a database](https://developers.cloudflare.com/d1/best-practices/query-d1/)・[Retry queries](https://developers.cloudflare.com/d1/best-practices/retry-queries/)・[Use indexes](https://developers.cloudflare.com/d1/best-practices/use-indexes/) | 2026-11-30〜12-08 | 2026-12-08 | Q1〜Q5 |
| [Cloudflare CLI（cf）](https://developers.cloudflare.com/cf/)・[GA changelog](https://developers.cloudflare.com/changelog/post/2026-12-08-general-availability/) | 1.0.0（2026-12-08） | 2026-12-09 | 道具 |
| [Wrangler v3 → v4](https://developers.cloudflare.com/workers/wrangler/migration/update-v3-to-v4/) | 2026-11-30 | 2026-12-09 | 道具 |

見直し: 四半期ごと（W1 の互換日の更新と一緒に）。
