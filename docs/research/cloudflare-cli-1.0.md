---
title: Cloudflare CLI (cf) 1.0 — Pantops 導入評価
date: 2026-12-09
tags: [pantops, cloudflare, cf-cli, wrangler, research]
status: User 承認（2026-12-09「全てタスクとして解決」）→ CF-002〜CF-004・OPS-002
---

# Cloudflare CLI (cf) 1.0 — Pantops 導入評価

> **その後（2026-12-09）**: User が全部をタスクにすると決めた。
> - 段階A → [CF-002](../quality-foundation/tasks/CF-002.md)（Wrangler 4・wrangler-action v4。済み・本番 Worker は User の反映待ち）
> - 段階B → CF-003（cf は調べるときだけ。決まりは [Cloudflare の基準](../standards/cloudflare.md) の「道具」）
> - 段階C → CF-004（保留。条件はこの文書の §8）
> - 提供元の変化を機械で見張る仕組み → OPS-002（[CI/CD](../ci-cd.md) の「提供元の変化を見張る」）
>
> 調査の後に確かめたこと:
> - `npx -y cf@1.0.0 docs search` と `cli search` は、クラウドのセッションでもログインせずに動いた
> - `cf d1 migrations apply` の履歴表の既定は `d1_migrations`（docs search の結果）。Pantops の sentinel 方式と合わないことが確かになった
> - `cf d1 insights` には `databases`・`queries`・`recommendations`（索引の提案）がある（cli search）
> - wrangler-action は v4 が最新で、Wrangler 4 が既定。`wranglerVersion` を省くと、入っている Wrangler を使う（README）

表記: **[公式]** 公式情報で確かめた事実 ／ **[repo]** リポジトリ・この環境で確かめた事実 ／ **[推測]** 確かめていない見立て ／ **[提案]** こちらの提案

## 1. 調査概要

- 調査日: 2026-12-09（UTC）
- 範囲: 公式 changelog・docs・blog・GitHub（cloudflare/cf）・npm、Pantops リポジトリ（develop = a3aa5ad, v0.284.7）、このクラウドセッションの環境
- しなかったこと: cf のインストール・実行、設定変更、ファイル編集、デプロイ、DB 操作。Cloudflare アカウントへのアクセス（このセッションに認証情報は無い）
- **結論: 「Wrangler と併用」。ただし先に Wrangler 3 → 4 の更新が必要。設定の移行（`cf migrate`）は今は見送る**

## 2. 公式情報

### 2.1 概要・リリース日
- [公式] 2026-12-08 に GA。「`cf` is the recommended default CLI for all Cloudflare projects, both new and existing.」（GA changelog）
- [公式] npm `cf@1.0.0`、公開 2026-12-08T19:07Z（`npm view cf`）。経緯: beta 2026-09-28 → rc.0 2026-11-16 → rc.9 2026-12-07 → 1.0.0
- [公式] 「Cloudflare API から生成した 2,900 以上のコマンド」（GA）。launch blog では「Wrangler は約 280 操作、cf は 3,000 以上」
- [公式] Node: `^22.23.0 || ^24.22.0 || ^26.12.0`（npm engines）。Bun 不可。コマンドは `cf` と `cloudflare`
- [公式] 注意: docs トップ（/cf/）は調査時点でまだ「cf 1.0 is in release candidate」と書いていた。docs の更新が changelog より遅れている

### 2.2 Wrangler との違い
- [公式] 設定は `wrangler.toml`/`wrangler.jsonc` ではなく、型付きの `cloudflare.config.ts`
- [公式] 「`cf dev`, `cf build`, and `cf deploy` read `cloudflare.config.ts`. They do not read `wrangler.jsonc` or `wrangler.toml` directly.」
- [公式] `cf` 自体は dev サーバーもバンドラーも持たない。Vite 系は Cloudflare Vite plugin 2.0（Wrangler に依存しない）。Vite 以外の Worker は Wrangler の esbuild に任せる（cf-wrangler delegate）
- [公式] delegate に必要な Wrangler: GA 記事は **4.163.0 以上**、1.0.0 のリリースノートは **4.161.0 以上**（公式の中で数字が食い違っている）
- [公式] 環境は `--env` ではなく `--mode`（「Replace `--env <NAME>` with `--mode <NAME>`」。設定はマージせず、mode ごとに全体を返す）
- [公式] 認証は Wrangler とは別。「`cf` keeps its own credentials and does not reuse a Wrangler login.」CI では `CLOUDFLARE_API_TOKEN` を最優先し、`CLOUDFLARE_ACCOUNT_ID` でアカウントを選ぶ。Global API Key は使えない

### 2.3 新機能・改善点（GA）
- `cloudflare.config.ts`（`bindings.d1()` など）、Build Output v1（`.cloudflare/output/v1/`）、`cf build` → `cf deploy --prebuilt`
- `cf migrate`、`cf observability tail`、`cf durable-objects export`（SQLite 型の DO の DB を、起こさずに取り出す）、`cf d1 insights ...`、`cf feedback send`、`cf self-update`、`cf whoami`
- deploy 時にソースマップを既定で上げる（2026-10-20）
- `cf deploy` で 100% ロールアウトへ置き換えるときに承認を求める（rc.8。`--force` で省略）

### 2.4 対応サービスとコマンド（Pantops に関係するもの）

| Wrangler（現在） | cf での相当 | 出典 |
|---|---|---|
| `wrangler dev` | `cf dev`（実体は Vite plugin か Wrangler へ委譲） | [公式] /cf/wrangler/reference |
| `wrangler deploy` | `cf deploy`（`--dry-run`、`--prebuilt`） | [公式] 同上 |
| `wrangler d1 execute --remote` | `cf d1 query <DATABASE_ID> --sql` | [公式] 同上 |
| `wrangler d1 execute --local` | `cf d1 raw <DATABASE_ID> --sql --local`（`cf d1 query` にローカル版は無い） | [公式] 同上 |
| `wrangler d1 migrations apply` | `cf d1 migrations apply <DATABASE_ID>`（既定でリモート） | [公式] 同上 |
| `wrangler secret put` | `cf workers secrets update <NAME> --worker <W>` | [公式] 同上 |
| `wrangler tail` | `cf observability tail --worker <W>`（Workers Logs が有効であること） | [公式] 同上 |
| **`wrangler pages deploy`** | **読んだ docs の範囲には無い**。近いのは `cf deploy ./dist`（assets だけの Worker） | [公式] 見つからない |
| DO の `[[migrations]]` | `worker.exports` と `exports.durableObject({ storage: "sqlite" })`。rename/delete は tombstone で書く | [公式] /cf/projects/cloudflare-config |
| `wrangler d1 time-travel info` | 未確認 | — |
| R2 | `cf r2 buckets list`、`cf r2 objects get/put/list/delete` | [公式] |

### 2.5 AI エージェント連携
- [公式] API コマンドは stdout に JSON、プロンプト・進捗は stderr。「When standard output is not a terminal, it contains only the result.」
- [公式] `cf cli search "<task>"`: ローカルで動き、ログイン不要。JSON で最大5件
- [公式] `cf schema <product> <command>`: API のパス・引数・本文の形を見せる
- [公式] エージェントを自動で見分ける（GitHub Copilot CLI、Kiro、Cline など。`AI_AGENT` を立てるハーネスも）
- [公式] 公式が勧める AGENTS.md の一文: 「When interacting with Cloudflare, use the `cf` CLI unless the project has a Wrangler configuration file.」
- [公式] cf 固有の MCP サーバーの設定は docs に無い。agent-setup（Skills と MCP を設定するもの）へのリンクだけ
- [公式] `cf feedback send`、MCP ツール `submit_feedback`

### 2.6 公式ドキュメントの検索
- [公式] `cf docs search "<query>"`: 最新の docs を検索して、ランク付きの JSON を最大5件返す。ログイン不要、インターネット接続が要る
- [公式] Markdown 本文は `curl -H "Accept: text/markdown" "$url"` で取れる（2026-10-16）

### 2.7 Dry Run の対応範囲
- [公式] 「Every API command also supports `--dry-run` to preview requests before sending them.」（リクエストを JSON で出すだけで、送らない）
- [公式] `cf deploy --dry-run` は API を呼ばず、認証も要らない。`cf deploy --prebuilt --dry-run` で検証できる
- [公式] `cf previews deploy --dry-run` は引数の確認だけ。`cf workers triggers deploy --dry-run`・`cf workers versions create --dry-run`・`cf migrate --dry-run`・`cf self-update --dry-run`
- [公式] 未解決の不具合 [#822](https://github.com/cloudflare/cf/issues/822): `cf previews deploy --dry-run` が、約束したアカウント照合をせずに 0 で終わる

### 2.8 設定ファイルの変更点（`cf migrate`）
- [公式] `cloudflare.config.ts` を作り、`package.json`・lockfile へ cf を足す。**Wrangler の設定ファイルは変えない**。上書きはしない。git の作業ツリーに変更があると書き込まない（`--force` で外せるのはこの確認だけ）
- [公式] 自動では移さないもの: **DO の migrations**、Workflows/Containers、D1 の `migrations_dir`/`pattern`/`table`。Workers Sites は「Not supported」。移せなかったところには `TODO(@cloudflare)` と throw を入れ、`cf dev/build/deploy` を止める
- [公式] 「You cannot roll back a Durable Object lifecycle change to a version from before the change.」
- [公式] 元に戻す手順（undo）は docs に無い。「使わなくなるまで Wrangler の設定ファイルは残す」という書き方だけ

### 2.9 Wrangler の今後
- [公式] launch blog（2026-09-28）: 「When the open beta ends we will release a final major version of Wrangler that directs you and your agent to use cf.」「maintenance support for Wrangler for 18 months after the beta ends」
- [公式] 2026-11-11 の changelog: 「Use `cf` for new projects. In an existing project, use the CLI that the project already uses.」
- [公式] npm `wrangler@latest` は 4.172.1。「最後のメジャー版」が出たかは確かめられなかった
- [推測] beta の終わりを GA（2026-12-08）とみるなら、保守は 2028 年半ばごろまで。公式に日付は出ていない
- [公式] **Wrangler v3 の保守**: 2025-03-13 の v4 告知では、バグ修正とセキュリティ更新は 2026年Q1 まで、重大なセキュリティ更新だけは **2027年Q1 まで**で、そこでサポート終了

### 2.10 非推奨・破壊的変更（1.0 の時点）
- [公式] deploy 時のアカウント照合: `CLOUDFLARE_ACCOUNT_ID` と Build Output の `accountId` が違うと、API を呼ぶ前に失敗する
- [公式] `cf update` は `cf self-update` に名前を変えた（古い名前は隠しエイリアスとして残る）。`cf init workers` は廃止。`cf migrate` は `--wrangler-config <PATH>` を使い、`--bundler`・`--no-install` は廃止
- [公式] rc.8: `cf r2 buckets` の7コマンドなどがエイリアス無しで名前を変えた。rc 期間中、API コマンドの名前変更が多い
- [公式] rc.9: 対応外の OpenNext ビルドは拒否する（Pantops には関係しない）

### 2.11 既知の不具合・制約
- [公式] known-issues: `@file` の省略記法を廃止（代わりに `"$(< ./file)"`）。あまり使われない API コマンドは 1.0 の前にまだ変わりうる、とあった
- [公式] `wrangler.config.ts` は experimental。Previews は DO が管理する Containers に対応しない
- [公式] 未解決の issue（2026-12-09、77件中の1ページ目だけを見た）:
  - [#889](https://github.com/cloudflare/cf/issues/889) `cf deploy --prebuilt` が Vite plugin 2.0 の JS chunk を上げない
  - [#903](https://github.com/cloudflare/cf/issues/903) DO のコード更新戦略が未対応
  - [#834](https://github.com/cloudflare/cf/issues/834) `cf dev --help` が、実際には受け付けない `--local`/`--persist-to` を載せている
  - [#948](https://github.com/cloudflare/cf/issues/948) cf-action で見えた不足

### 2.12 公式の推奨移行手順
- [公式] `cf migrate --dry-run` → `cf migrate` → `cloudflare.config.ts` の TODO を片付ける → `package.json`・CI の `wrangler dev|deploy|types` を `cf` へ → `cf build` と `cf deploy --dry-run` で確かめる
- [公式] 移さなくても、cf のリソース系コマンド（例 `cf d1 list`）は Wrangler のプロジェクトで使える。build 系は、移していない Wrangler の設定があると CI ではファイルを変えずに止まる

## 3. 現在の利用状況（Pantops）

### 3.1 設定ファイル上の情報 [repo]
- Wrangler: `worker/package.json` は `^3.114.0`、入っているのは **3.114.17**（npm の dist-tag では `legacy`）。app/・e2e/ は Wrangler に依存しない（e2e は `npx wrangler` を worker 側で使う）
- cf: 未導入（依存にも PATH にも無い）
- `worker/wrangler.toml`（TOML）:
  - `compatibility_date = "2025-01-01"`、`nodejs_compat`、`upload_source_maps = true`、`[observability] enabled`
  - `[vars]` 4つ、DO 2クラス（`RoomDO`・`StoreFeedDO`、SQLite 型、`[[migrations]]` v1/v2）
  - D1 `inventory-store`、R2 `inventory-images`、Cron `0 * * * *`
  - `[env.pro_review]` で Worker・D1・R2・DO を別に持つ
- フロント: Cloudflare **Pages**（`inventory-app`、`develop` branch）。Vite でビルドし `wrangler pages deploy`
- 秘密: VAPID 3つ（`wrangler secret put`、CI の production-backend で入れる）
- D1 migration: **Wrangler 標準の履歴テーブルを使わず、sentinel 方式**（`scripts/migrate.sh`。実際の table/index があるかで判断）。`docs/ci-cd.md` に「`wrangler d1 migrations list` の結果は使わない」と明記
- Node: CI は `node-version: 24`、このセッションは v22.23.5

### 3.2 CI/CD の依存 [repo]
| workflow | Cloudflare 操作 |
|---|---|
| `develop-preview.yml` | `cloudflare/wrangler-action@v3` → `pages deploy`（Wrangler の版は固定していない） |
| `production-backend.yml` | `migrate.sh`（`wrangler d1 execute --remote`）、wrangler-action `deploy`（`workingDirectory: worker`）、`npx wrangler secret put` |
| `pro-review.yml` | `migrate.sh`、`deploy --env pro_review`、`pages deploy` |
| `ci.yml` | E2E: `wrangler dev --local` と `wrangler d1 execute --local`（Miniflare） |
| `scripts/` | `preflight-prod.sh`（`d1 time-travel info`）、`sizes.sh`、`errors.sh`、`deploy.sh` |

- 認証: `CLOUDFLARE_API_TOKEN`（secret）と `CLOUDFLARE_ACCOUNT_ID`（workflow の env）
- [推測] wrangler-action@v3 がどの Wrangler 版で動いていたかは、実行ログを見ていないので未確認。CF-002 で v4 にし、版を worker の lockfile に揃えた

### 3.3 Claude Code まわり [repo]
- リポジトリに `.claude/`・`.mcp.json` は無い。Cloudflare の Skills・MCP・Hooks・Plugins は無い
- このクラウドセッションにも Cloudflare 関係の Skill・Plugin・MCP は無い。`CLOUDFLARE_*` の環境変数も無い
- 指示:
  - `AGENTS.md`「Cloudflare の変更では `docs/standards/cloudflare.md` と実装時点の公式ドキュメント・利用可能な Cloudflare skills を確認する」
  - `docs/standards/cloudflare.md`（W/D/Q の決まり。コマンド例は Wrangler）
  - `CLAUDE.md`: 本番デプロイ・本番 migration は明示依頼が必要

### 3.4 実際の稼働環境（このセッションから確かめられた範囲）
- 本番 Worker・D1・Pages は、このセッションからは見られない（認証情報が無い）。稼働中の Wrangler 版、Cloudflare 側の設定（ダッシュボードの値）、トークンの権限範囲は **未確認**
- User の手元（Windows）にある Wrangler のログイン・Skills・MCP も **未確認**（手元の機械はつながっていない）

## 4. 互換性評価

| 観点 | 評価 |
|---|---|
| 既存環境との互換 | build/dev/deploy は**そのままでは使えない**（cf は `wrangler.toml` を読まない）。リソース・docs 系は今のままで使える [公式] |
| Wrangler との併用 | **できる**。「You can run `cf` resource commands alongside an existing Wrangler project without changing it.」[公式] |
| 設定ファイルの移行 | cf で build/deploy するなら要る。DO migrations と D1 の設定は手で移す。env は `--mode` へ。**Pages は移す先が無い** [公式] |
| 既存のコマンド・スクリプト | 併用なら影響しない。移行すると `migrate.sh`・`preflight`・`sizes`・`errors`・E2E の起動・3つの workflow を書き換えることになる [repo] |
| CI/CD | 併用なら影響しない。移行するとアカウント照合（Build Output の accountId）、`--force` の要否、Node 版（engines）が新しく効いてくる [公式] |
| DB・ストレージ | `cf d1 migrations apply` は Pantops の sentinel 方式に合わない [repo]。[推測] 標準の履歴テーブルが空なので、全部を当て直そうとするおそれがある。**使わない** |
| 本番環境 | 併用で読み取りだけなら影響しない。DO の lifecycle 変更は前の版へ戻せない [公式] |
| 認証・権限 | cf は Wrangler のログインを使わない。CI の API トークンは env で使える。[推測] API 全体を触るには、今のトークン（deploy 用）とは別の権限設計が要る |
| ロールバック | 併用: cf を外すだけ。移行: `cloudflare.config.ts` を消して Wrangler の設定へ戻す（`cf migrate` は Wrangler の設定を残す）。ただし DO の lifecycle は戻せない |

**移行に伴う主なリスク**
- Pages を置き換えられない（Workers static assets へ移るという別の大きな設計変更になる）
- DO migrations を手で移すことになり、戻せない
- D1 migration の流儀が合わない
- Wrangler 3 からいきなり cf への二段跳びになる
- コマンド名がまだ変わっている途中（rc.8・rc.9 で名前変更が続いた）
- docs の更新が遅れている

## 5. 導入メリット（Claude Code の視点）

| 観点 | 効果 | 区分 |
|---|---|---|
| 最新の公式 docs を取る | `cf docs search` でランク付きの JSON（最大5件）＋ Markdown の取得。今の WebSearch → web-fetch より短く、正確な URL に着ける | [公式] 機能 ／ [推測] 効果 |
| コマンドを見つける | `cf cli search`・`cf schema` で、推測で書かずに済む。ログイン不要 | [公式] |
| リソースの調査・管理 | API 全体を JSON で扱える。ただし認証情報が要る | [公式] |
| D1 の性能分析 | `cf d1 insights ...`（サブコマンドの詳細は未確認）。今は `sizes.sh` と `EXPLAIN` だけ | [公式] 存在 ／ 細部は未確認 |
| ログ・障害の調査 | `cf observability tail`（Workers Logs は有効）。`cf durable-objects export` で DO を起こさずに中身を取れる。ただし店のデータが含まれる | [公式] |
| 構成の把握・セキュリティ監査・コスト | API 全体を覆うので原理的には取れる。具体的なコマンドは未確認 | [推測] |
| デプロイ前の安全確認 | `--dry-run` は全 API コマンドにある。ただし build/deploy の dry-run は移行が前提 | [公式] |
| トークン・コンテキスト | 結果は JSON だけで短い。必要なときに `cf schema` で引くので、MCP のツール定義を常に読み込むより軽い | [推測]（測っていない） |

**このクラウドセッションでの制約**: Cloudflare の認証情報が無い。docs search・cli search はログイン不要なので使えるはずだが、npm と Cloudflare docs の host にプロキシ経由で届くかは試していない。

### CLI・MCP・Skills の役割分担 [提案]
- **Wrangler 4**: build・dev・deploy・Pages・E2E（Miniflare）・secret。CI の唯一の実行手段のまま
- **cf**: docs 検索・コマンド検索・**読み取りの**調査（list、insights、observability tail）。CI の依存にはしない
- **MCP**: 今は入れない。入れるなら docs 系の MCP は `cf docs search` と重なるので、どちらか一方にする
- **Skills / 決まり**: `docs/standards/cloudflare.md` を正本のままにする。cf のコマンドは「調べる」の欄にだけ足す

## 6. 評価表

| 評価項目 | 現状 | 導入後の変化 | メリット | リスク | 推奨対応 |
|---|---|---|---|---|---|
| CLI の版 | Wrangler 3.114.17（legacy、2027Q1 で保守終了） | cf の delegate には Wrangler ≥4.161/4.163 が要る | — | v3 の保守切れ | **先に Wrangler 4 へ上げる**（cf と関係なく必要） |
| 設定ファイル | `wrangler.toml` | 移行すると `cloudflare.config.ts` | 型がつく | DO・D1・env を手で移す。戻しにくい | 今は移さない |
| Worker の deploy | wrangler-action | 移行すると `cf deploy` | dry-run・アカウント照合 | 中身は結局 Wrangler（esbuild）への委譲 | Wrangler のまま |
| Pages | `wrangler pages deploy` | cf には無い | — | 置き換え不能 | Wrangler のまま |
| D1 migration | sentinel 方式（`migrate.sh`） | `cf d1 migrations apply` は合わない | — | 全部を当て直すおそれ | 使わない。決まりに明記 |
| DO | `[[migrations]]` v1/v2 | `worker.exports` へ手で移す | — | 戻せない | 移さない |
| E2E・ローカル | `wrangler dev --local` | 変わらない | — | — | Wrangler のまま |
| docs の取得 | WebSearch・web-fetch | `cf docs search` | 速く、正確 | 外部への通信 | 併用で使う |
| 調査（D1・ログ・DO） | ダッシュボード・`sizes.sh` | insights・tail・export | 調べが速い | 本番データ・トークンの扱い | 読み取り専用トークンで、User の手元から |
| CI | Wrangler だけ | 変えない | — | — | 変えない |
| Claude Code | Cloudflare の道具なし | cf の検索系が使える | 推測で書くのが減る | 秘密情報をセッションへ渡すこと | 検索系だけ。トークンは渡さない |

## 7. 判断

**Wrangler と併用（＝ build/deploy は Wrangler のまま、cf は検索と読み取りだけ）。設定の移行は見送り。**

根拠:
1. Pantops が頼っている Pages・sentinel 方式の D1 migration・DO の migrations を、cf はそのままでは扱えない（Pages は手段が無く、DO は戻せない）。[公式][repo]
2. Pantops の Worker は Vite ではなく esbuild でビルドするので、cf の build/deploy も中身は Wrangler への委譲になる。移行で得るものが小さい。[公式]
3. 公式自身が「既存プロジェクトは、そのプロジェクトが使っている CLI を使う」と書き、AGENTS.md の文例でも「Wrangler の設定ファイルがあれば cf を使わない」としている。[公式]
4. 1.0 が出たのは前日で、docs の更新が遅れ、rc 期間中にコマンド名の変更が続き、dry-run の不具合も残っている。「新しいから」で本番の経路を変える理由にはならない。
5. 一方で、`cf docs search`・`cf cli search` はログイン不要で、副作用が無い。Claude Code の「推測で書かない」を助ける。[公式]
6. 本当に急ぐのは **Wrangler 3 の保守が 2027年Q1 で切れること**。これは cf を入れるかどうかと関係なく対応が要る。[公式]

## 8. 移行計画（承認されたら）[提案]

### 段階A — Wrangler 3 → 4（cf より先。独立したタスク）
1. 公式の [update-v3-to-v4](https://developers.cloudflare.com/workers/wrangler/migration/update-v3-to-v4/) を読み、Pantops に関係する破壊的変更を洗い出す（Node 16 は対象外、`kv` の既定、legacy assets は使っていない、など）
2. `worker/` で `wrangler@4` にし、wrangler-action の `wranglerVersion` も固定する（`docs/ci-cd.md` に積み残しとして書いてあるもの）
3. 検証:
   - E2E gate（`wrangler dev --local`・`d1 execute --local`）
   - worker test
   - pro_review へ deploy して画面確認
   - production-backend の preflight
4. 本番は User が production-backend を押す
5. ロールバック: commit を revert（package.json・lockfile）して、前の commit で production-backend を当て直す。DO・D1 の形は変わらないので戻せる

### 段階B — cf を「検索と読み取り」の道具として足す
1. User の手元に入れる（`npm install --global cf`）。リポジトリの依存にはしない
2. 読み取り専用の API トークンを別に作る（deploy 用のトークンを流用しない）
3. 検証:
   - `cf auth whoami`
   - `cf d1 list`
   - `cf docs search "..."`
   - `cf observability tail --worker inventory-sync` で読めること
   - 書き込み系を `--dry-run` で確かめ、送られないこと
4. `docs/standards/cloudflare.md` の「調べる」の欄に cf の検索系を足す。`AGENTS.md` に「このリポジトリは Wrangler。cf は docs 検索と読み取りだけ。`cf d1 migrations apply` は使わない」を書く
5. ロールバック: cf をアンインストールし、読み取り用トークンをダッシュボードで無効にする。リポジトリへの影響は docs 2行だけ

### 段階C — 設定の移行（今はしない。もう一度評価する条件）
- 条件:
  - Wrangler の「最後のメジャー版」が出る
  - cf が Pages に対応するか、Pantops が Workers static assets へ移ると決める
  - DO の更新戦略の issue（#903）が解決する
- そのときも、まず作業 branch で `cf migrate --dry-run` だけ行い、差分を読んでから決める

## 9. 参考URL（確認日 2026-12-09）
- GA: https://developers.cloudflare.com/changelog/post/2026-12-08-general-availability/
- RC: https://developers.cloudflare.com/changelog/post/2026-11-17-release-candidate/
- Beta: https://developers.cloudflare.com/changelog/post/2026-09-28-cloudflare-cli-beta/
- cf changelog の一覧: https://developers.cloudflare.com/changelog/product/cf/
- docs: https://developers.cloudflare.com/cf/ （llms.txt: https://developers.cloudflare.com/cf/llms.txt ）
- Wrangler から: https://developers.cloudflare.com/cf/wrangler/ ・ https://developers.cloudflare.com/cf/wrangler/migrate/ ・ https://developers.cloudflare.com/cf/wrangler/reference/
- 設定: https://developers.cloudflare.com/cf/projects/cloudflare-config/
- エージェント: https://developers.cloudflare.com/cf/agents/
- CI: https://developers.cloudflare.com/cf/ci/ ・ 環境変数: https://developers.cloudflare.com/cf/environment-variables/
- 既知の不具合: https://developers.cloudflare.com/cf/known-issues/
- Launch blog: https://blog.cloudflare.com/cloudflare-cf-cli-launch/
- GitHub: https://github.com/cloudflare/cf ・ https://github.com/cloudflare/cf/releases ・ https://github.com/cloudflare/cf/issues
- npm: https://www.npmjs.com/package/cf （`npm view cf` で 1.0.0 を確認）
- Wrangler v4 の告知（v3 の保守期限）: https://developers.cloudflare.com/changelog/post/2025-03-13-wrangler-v4/
- v3→v4: https://developers.cloudflare.com/workers/wrangler/migration/update-v3-to-v4/

## 10. 未確認のまま残したこと
- CHANGELOG.md の本文（GitHub が本文を返さなかった）。rc.1〜rc.6 の詳細（要約でしか読めていない）
- `cf d1 insights` のサブコマンド。cf での time-travel の相当
- `cloudflare.config.ts` の docs の後半（取得が途中で切れた）
- cf の issue の2〜4ページ目
- CI で実際に動いている Wrangler の版。本番トークンの権限範囲
