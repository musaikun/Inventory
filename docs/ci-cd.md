---
summary: CI・develop＝本番の画面・本番 Worker のボタン・docs の Obsidian 同期
status: 現行
covers:
  - .github/workflows/ci.yml
  - .github/workflows/develop-preview.yml
  - .github/workflows/production-backend.yml
  - .github/workflows/docs-to-obsidian.yml
reviewed: 2026-10-02
---

# CI/CD パイプライン

- **Status:** 現行。ただしWeb production release経路は未完成
- **Role:** repositoryにあるCI、preview deploy、手動deploy候補と既知gapを説明する
- **Source of truth:** 実行内容は`.github/workflows/*.yml`、`app/package.json`、
  `app/vitest.config.js`、`worker/package.json`、`scripts/*.sh`。Web公開可否は
  [Web公開準備](quality-foundation/web-release-readiness.md)を正とする
- **Repository sync:** 2026-10-02 / `develop@49227ff`。外部deploymentの最終実績は各dated記録のままで、release前に再確認する

現在の自動化対象は`develop`のCloudflare Pages previewと、手動実行する分離Pro Review Pagesです。
D1、Worker、本番Pagesは自動変更しません。現在のscriptはproduction手順として未確定であり、
User承認だけでなく[Web公開準備](quality-foundation/web-release-readiness.md)のgate解消が必要です。


## 公開中のWorkerの死活確認（`Worker Health Check`）

フロントから見た障害は、原因が何であれ `Failed to fetch` の一語になる。ブラウザはCORSヘッダーの
無い応答を読めないため、**Workerが消えていても、originの許可が外れていても、画面上は同じに見える**。
実際に2回起きている。

| 日 | 対象 | 実際に起きていたこと |
|---|---|---|
| 2026-08-28 | 本番 | `ALLOWED_ORIGIN` と実host名の食い違い（403にCORSが付かない） |
| 2026-09-18 | Pro Review | Workerのscriptが消え、Cloudflareの404が返っていた |

どちらも「誰かが画面を開くまで気付けなかった」。`scripts/health-check.sh` を定期実行し、
**runが失敗すること自体を通知**にする。secretsは使わず、外側から公開エンドポイントを叩くだけ。

確認する内容（1つでも欠ければ非ゼロ終了）:

1. 本番 / Pro Review それぞれの `/health` が `200 OK` を返す
   （Workerがそのhostに載っていなければ、Cloudflareが本文の無い404を返す）
2. それぞれの許可originへのpreflightで `Access-Control-Allow-Origin` が返る
3. 許可していないoriginへは返さない（fail-closeの緩みの検知）

手元でも同じものを走らせられる。

```
./scripts/health-check.sh
PRO_REVIEW_WORKER=https://example.workers.dev ./scripts/health-check.sh   # 対象の差し替え
```

> **default branch は `develop`**（D-045・2026-11-28 User）。GitHubの`schedule`と`workflow_dispatch`は
> default branchのworkflowを使うので、GitHubの設定で切り替えた時点から、`develop`に置いた定期実行が動き、
> 手動実行の branch も既定で `develop` になる。


## 「Proだけ反映されない」の正体（workflow間の非対称）

無料版とProは**別々にdeployされる**。同じ`develop`への push で2つのworkflowが同時に走り、
それぞれ別のPages project・別のWorker・別のD1へ出る（D-018の分離）。

| | 無料版（`Develop Pages Preview`） | Pro（`Pro Review Pages`） |
|---|---|---|
| Pages | `inventory-app` / `develop` | `inventory-app-pro-review` / `pro-review` |
| Worker | 触らない（**本番Workerを参照**） | `inventory-sync-pro-review` を同じrunでdeploy |
| D1 | 触らない | `inventory-store-pro-review` の未適用migrationを適用 |

**Pro側のjobのほうが工程が多い**（D1 migration → Worker deploy → Pages deploy）。
片方だけ落ちるのは、まずこの非対称を疑う。

さらに2026-09-19まで、**testに渡る環境変数が2つのworkflowで違っていた**。

- `Develop Pages Preview` は `VITE_SYNC_WORKER_URL` を**job全体のenv**に置いていた
  → testにも入り、`utils/api.js` の `HTTP_BASE` が埋まる。`api.js` をmockしていないtestは
  jsdomから**本番Workerへ実際に fetch を飛ばす**
- `Pro Review Pages` は最初から**build stepだけ**に渡していた
  → `HTTP_BASE` が空で、`apiFetch` は即 reject する

同じtestが別の非同期経路を通るため、**同じcommitで無料版は通りProだけ落ちる**ことが続いていた
（run #97 / #101 / #102 / #105）。`VITE_SYNC_WORKER_URL` をbuild stepだけへ移し、
**手元・無料版・Proの3つが同じ条件でtestを走らせる**形に揃えた。testから本番Workerへ
fetchが飛ぶこと自体も無くなる。

> 原則: **testに影響する環境変数をjob全体のenvへ置かない。** build/deployに要るものは
> そのstepにだけ渡す。片方のworkflowだけに置くと、この形の非対称が生まれる。

## 証拠と文書の責務

| 種別 | 正本 / 記録先 |
|---|---|
| 恒久回帰シナリオ | [`test-cases.md`](test-cases.md) |
| 変更task固有の検証 | `quality-foundation/tasks/<ID>.md` |
| Web release gate | [`web-release-readiness.md`](quality-foundation/web-release-readiness.md) / [`WEB-001.md`](quality-foundation/tasks/WEB-001.md) |
| 一回のCI・build・deploy実績 | GitHub Actions run / `session-log.md` |

過去runの成功を現在HEADやproductionの成功へ読み替えません。証拠には対象commit、run URL、
command/step、環境、未検証範囲を残します。

## ブランチモデル

| イベント | 動作 | 反映先 |
|---|---|---|
| `develop` へ push | 関門（E2E core＋smoke → Worker/App の芯のtest → 本番Workerとの経路の突き合わせ）→ Appビルド → Pages。**利用者が使う本番の画面**（D-069）。画面のテストは `ui-tests` で回り、落ちても止めない | `develop.inventory-app-c40.pages.dev` |
| Actionsの手動実行 | 同じdevelop preview workflowを再実行 | `develop.inventory-app-c40.pages.dev` |
| `Pro Review Pages`を手動実行 | Worker/App test → Pro build → Access保護Preview | `pro-review.inventory-app-pro-review.pages.dev` |
| `Production Backend`を手動実行 | 芯のtest → 本番の画面との経路の突き合わせ → 本番D1 preflight →（apply時のみ）migration → 本番Worker deploy → 同じcommitの画面（develop-preview）を起動 | Worker `inventory-sync` / D1 `inventory-store` |
| `Worker Health Check`（6時間ごと / 手動） | 公開中のWorkerを外から確認。落ちていたらrunが失敗し、それが通知になる | 変更しない（読むだけ） |
| `main` / その他branchへpush | 自動処理なし（2026-08-28に無ゲートの `deploy.yml` を削除・下記）。`main` は 2026-09-19 で止めた古い版で、使わない（D-045） | — |
| テスト失敗時 | デプロイは実行されない（ゲート） | — |

- **develop の画面は本番として使っている（User 2026-12-06 → D-069）**。`develop` push は画面だけを更新し、D1・Worker は変更しない。
  push はそのまま利用者に届く。
- 連続 push は古い実行を自動キャンセル（`concurrency`）。

> **画面とサーバーの版をそろえる（D-069）**: 画面（develop-preview）と Worker（Production Backend）は別々に出る。
> 2026-12-05、画面の deploy が不安定なテストで止まっているあいだに Worker から申し送りの経路を消し、
> 本番の申し送りが壊れた。今は次の3つで防ぐ（`scripts/check-api-contract.mjs`）。
>
> - Production Backend は、**本番に出ている画面**（develop-preview の最後の成功 commit）が呼ぶ経路が
>   この Worker に全部あるときだけ進む（preflight でも確かめる）
> - develop-preview は、**本番に出ている Worker**（Production Backend の最後の apply 成功 commit。run 名に `apply` が付く）に
>   これから出す画面が呼ぶ経路が全部あるときだけ画面を出す。apply の記録がまだ無いうちは warning で通す
> - Production Backend の apply が終わると、同じ commit の develop-preview を起動して画面を続けて出す
>
> 経路は形だけを見る（method・認証は見ない）。画面側は呼び出しに直接書いた文字列だけを拾う（変数経由は見落とす）。

> **本番backendの経路は1本だけ**: `Production Backend (D1 + Worker)` の手動実行。
> 2段階（`preflight` → `apply`）で、`apply` は合言葉 `APPLY-PRODUCTION` と
> **branch = develop** の両方が揃ったときだけ通る。
>
> 以前は `.github/workflows/deploy.yml` が `main` への push で
> migration → Worker → Pages production を**承認ゲート無しに**実行していた
> （develop では 2026-07-26 に削除済み、`main` にだけ1か月前の版が残っていた）。
> `main` の `scripts/migrate.sh` も 0009 までの古い版で 0010〜0017 を当てられなかった。
> 二重の本番deploy経路を残さないため、`main` 側も 2026-08-28 に削除した。
>
> 以前は workflow を `main` にも置いていた（workflow_dispatch はデフォルトブランチに
> ファイルが無いと Actions のUIへ出ないため）。default branch を `develop` にした（D-045）ので、
> 実行時の branch は既定で develop になる。古い `main` を選んだ apply は workflow 側のガードで止まる。

> **develop の画面は本番 Worker / 本番 D1 を見る**（D-069。本番として使っているため意図どおり）。
> 試しの操作は本番のデータに書かれるので、実機テストはテスト用の店舗コードで行う。
> backend まで分離した確認環境は Pro Review。

## 現行CIの検証範囲

**develop以外のbranchとPR**は`ci.yml`が、Worker test・App test/build・E2E・docs検査を4 jobで並列に回します（2026-11-07に`test.yml`を統合）。
deployはせず、secretsも使いません。並行セッションのbranchが壊れていても`develop`へ合流するまで分からなかったためです。
`develop-preview.yml`も、testの前に同じdocs検査（`node scripts/check-docs-links.mjs`）を行います。
2026-11-24から`develop-preview.yml`でも`e2e` jobを回し、**E2Eが通ったときだけ**test・build・previewのdeployへ進みます（`needs: e2e`）。
2026-12-06 から、`e2e`・`worker-unit`（docs検査・lint・Worker の unit・経路の突き合わせ）・`app-unit`（lint・App の芯の unit）・`app-build`（本番向け build）を同時に回し、全部通ったときだけ `deploy` job が build 済みの `app/dist`（artifact）を出します（`needs: [e2e, worker-unit, app-unit, app-build]`）。push から画面が出るまで約5分 → 2分前後が目安。
E2E の起動は、migration をつないで1回で当てる（`e2e/scripts/start-worker.sh`）、テストの前提の SQL は `node:sqlite` で手元の D1 へ直接流す（`e2e/tests/helpers.js` の `localSql`）、ブラウザは `~/.cache/ms-playwright` をキャッシュする、の3つで縮めた。
ブラウザを入れる step（`Install browser`）は `timeout-minutes: 8`。OS の部品（apt）の取得元が遅いと止まるため（2026-12-08 に job の上限20分まで止まった）。打ち切られたら re-run する。

**2026-12-06 から関門を芯のテストと画面の最小確認に絞った（D-069・[テストの基準](standards/testing.md)）。**
`develop-preview.yml`・`production-backend.yml`・`pro-review.yml`・`ci.yml` は、Node 24で次を実行します。

| 対象 | workflowの実行 | 関門か | 実際の範囲 |
|---|---|---|---|
| Worker | `worker`で`npm ci` → `npm test` | 関門 | 先に ESLint の `no-undef`（`worker/` と `shared/`）、続けて Worker packageのVitest全部（`test/apiContract.test.js` で同じ作業ツリーの画面と経路も突き合わせる） |
| App（芯） | `app`で`npm ci` → `npm run test:gate` → `npm run build` | 関門 | 先に ESLint の `no-undef`、続けて `src/components/**` と `src/App.*.test.js` を除いた Vitest と production build |
| E2E（芯＋最小確認） | `e2e`で`npm run test:gate` | 関門 | `tests/core/`（画面なし）と `tests/smoke.spec.js`（起動・登録→棚卸完了→別端末ログイン） |
| 画面のテスト | `ui-tests` job: `app`で`npm run test:ui`、`e2e`で`E2E_UI_ONLY=1 npx playwright test` | **関門ではない** | 落ちても deploy を止めない。job summary と warning に出る。落ちたら直すか消すかを決める |
| 経路の突き合わせ | `node scripts/check-api-contract.mjs --app-ref/--worker-ref` | 関門 | 上の「画面とサーバーの版をそろえる」 |
| Pages | 上記成功後に明示したbranchへdeploy | — | deploy commandの成功まで。公開routeの機能確認ではない |

App/Workerのtestはpackage分離済みで、件数は文書へ固定しません。

**根幹のE2E**（2026-11-29〜・`e2e/tests/core/`）: ブラウザを使わず HTTP・WebSocket で Worker に直接つなぎ、記録・認証・権限・同期のプロトコルを確かめる。画面の変更では壊れない。関門の e2e job で `tests/smoke.spec.js` と一緒に回る。

**E2E**（2026-11-02〜・`ci.yml`の`e2e` job）: `e2e/` のPlaywright E2E（ローカルWorker=Miniflareで DO/D1 を模擬・毎回まっさらなD1）を回します。secretは使わず、deployもしません。
E2Eは実browser＋ローカルWorkerであり、remote（本番・preview）のWorker/D1/DOは通しません。
production URLへの自動smoke、失敗時の自動rollbackもありません。`npm test`とPages deploy成功だけで
`WEB-09` / `WEB-10`を完了にしません。

## Web production release（未完成）

現時点で「安全に再現できるproduction deploy」は完成していません。

| Gap | 2026-08-04のrepository / remote evidence | 完了条件 |
|---|---|---|
| canonical / production | `inventory-app.pages.dev`は実projectと一致せず、`inventory-app-c40.pages.dev`のproductionは旧build | Userがcanonical/resourceを固定し、対象SHAをproduction URLで確認 |
| routing | develop previewの`/privacy`、`/terms`、`/support`はredirect loop | extensionless/`.html`の最終200、本文、CSPを実probe |
| Worker/CORS | remote Workerは任意Originを反射する旧状態。repositoryの許可Originも実Pages hostと不一致 | 設定/test更新後にWorkerをdeployし、許可/拒否Originを実probe |
| production branch | workflowのpreview branchは明示済みだが、`scripts/deploy.sh`のPages deployは`--branch`なし。setup例の`main`は実project状態の証拠ではない | production branchをrepositoryと実projectで固定し、deploy commandへ明示 |
| Wrangler | 2026-12-09（CF-002）: Wrangler 4 へ上げ、workflowは`wrangler-action@v4`。Worker の deploy は`worker/`に入れた版、Pages の deploy は`worker/package-lock.json`の版を`wranglerVersion`で渡す（全部同じ版）。手動frontendはWrangler依存のない`app`から`npx wrangler`を実行 | release記録へ`wrangler --version`を保存 |
| rollback | last-known-goodのdeployment ID、Worker version、切戻しcommand、判定手順がない | Pages/WorkerのrollbackをD1 recoveryと分離して実演・記録 |
| D1 | production適用状態はrelease前に確定 | read-only preflight後、User承認下で未適用分を**0018まで番号順に**適用しschema確認。0012は`DROP TABLE`を含む不可逆点。0015/0016はmigration適用〜Worker deployの間に取込・完了を行わせないmaintenance条件つき。0017/0018適用前に新Workerをdeployしない（[Web公開準備](quality-foundation/web-release-readiness.md)の「切替境界」） |
| critical E2E | browser E2Eのdependency/script/workflowなし | 登録→棚卸→同期/再接続→別browser履歴→削除を本番相当環境で安定実行 |
| production smoke | 公開URLを検証するscript/jobなし | 主要route、API、CORS、PWA、legal、削除を対象SHA付きで確認 |

修正後の標準順序は、clean test/build/audit → D1 preflight/migration → Worker/CORS probe →
Pages production deploy → public smoke → observability確認です。実行証拠は
[WEB-001](quality-foundation/tasks/WEB-001.md)へ残します。

Cloudflare公式では、`wrangler pages deploy`の`--branch`を省略するとGit branchを推論します。
またPagesは`.html`をextensionless URLへredirectします。現在のscript/routingはこの挙動を前提に修正します。

- [Wrangler Pages configuration](https://developers.cloudflare.com/pages/functions/wrangler-configuration/)
- [Serving Pages](https://developers.cloudflare.com/pages/configuration/serving-pages/)

## Pro Review

Pro Reviewは`inventory-sync-pro-review`、`inventory-store-pro-review`、専用Durable Objectsへ接続し、
production dataと分離する。通常buildは無料枠のままで、専用build変数2つが一致した場合だけPRO制限を解除する。
初期構築、Access、Free枠、手動更新手順は
[`quality-foundation/pro-review-runbook.md`](quality-foundation/pro-review-runbook.md)を正とする。

## develop preview初回セットアップ（production正本ではない）

以下はpreview workflowを動かすための構成メモです。既存projectへ再実行せず、実resource、権限、
production branchはWEB-001のpreflightでread-only確認してから扱います。

### 1. Cloudflare API トークンを発行

1. Cloudflare ダッシュボード → 右上アイコン → **My Profile** → **API Tokens**
2. **Create Token** → テンプレートではなく **Create Custom Token**
3. 権限（Permissions）を以下にする:
   - `Account` → `Cloudflare Pages` → **Edit**
4. Account Resources を対象アカウントに限定 → **Create Token**
5. 表示されたトークン文字列をコピー（再表示不可なので注意）

### 2. GitHub にシークレットを登録

GitHub リポジトリ → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**

| Name | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | 手順1でコピーしたトークン |

> `CLOUDFLARE_ACCOUNT_ID` と `VITE_SYNC_WORKER_URL` はワークフローに直書き済み
> （どちらも公開情報のためシークレット不要）。

### 3. Pages プロジェクトを作成（未作成なら）

```bash
npx wrangler pages project create inventory-app --production-branch=main
```

ここまででdevelop preview workflowを動かす前提が揃います。production公開準備の完了は意味しません。

## 動作確認

1. `develop`へpush → Actionsタブで`Develop Pages Preview`が走る
2. Worker/AppテストとAppビルドが成功した場合だけPages deployへ進む
3. `https://develop.inventory-app-c40.pages.dev`で反映を確認する

[`develop Actions run 30882005257`](https://github.com/musaikun/Inventory/actions/runs/30882005257)は
`develop@bc9fb85`を対象に、Worker/App test、App build、develop Pages preview deploy stepが成功しました。
これはpreview pipelineの履歴証拠だけです。production deploy、production smoke、legal routeの最終200、
critical E2Eの証拠ではありません。実際に同previewのlegal 3 routeにはredirect loopが残っています。

## 手動デプロイ候補（productionでは使用不可）

GitHub Actions が落ちている / ローカルから直接出したい場合は従来どおり:

```bash
./scripts/deploy.sh          # 全部
./scripts/deploy.sh backend  # D1 + Worker のみ
./scripts/deploy.sh frontend # ビルド + Pages のみ
```

現行のdevelop CIはD1 migrationを実行しない。手動の`backend`/全体deployだけが
`scripts/migrate.sh`を呼び、schema sentinelを確認して未適用分を適用する。

`npx wrangler d1 migrations list`の結果は使用しない。このrepositoryはWrangler標準の
migration履歴tableではなくschema sentinel方式を使うため、適用状態は実table/index/triggerで判定する。

> **注意:** WEB-001でproduction branch、resource、Wrangler版、rollbackが固定されるまで、
> 上記`deploy.sh`をproduction公開手順として実行しません。

## docs を Obsidian へ（`Docs to Obsidian`）

`develop` で `docs/`・`AGENTS.md`・`CLAUDE.md` が変わるたびに、R2 の docs 専用バケット `pantops-docs` へ写す
（2026-12-08 User 依頼）。PC・スマホの Obsidian は Remotely Save プラグインでこのバケットを読み、
起動時と数分おきに最新になる。

- 本番の R2（品目の画像）とは別のバケット。トークンはこのバケットだけに限るので、本番の画像・D1・Worker には触れない
- バケットは非公開のまま（docs には内部の設計・セキュリティの情報がある）
- 正本は repository の docs。バケットは写しで、Obsidian 側で編集しても次の同期で上書き・削除される
- 鍵が未登録の間は workflow は何もせず緑で終わる

### 初回セットアップ（User）

1. Cloudflare → **R2** → **Create bucket** → 名前 `pantops-docs`（公開アクセスは付けない）
2. R2 → **Manage R2 API Tokens** → **Create API token** → 権限 **Object Read & Write**、
   **Specify bucket** で `pantops-docs` だけを選ぶ → Access Key ID と Secret Access Key を控える（再表示不可）
3. GitHub → Settings → Secrets and variables → Actions に登録: `R2_DOCS_ACCESS_KEY_ID`、`R2_DOCS_SECRET_ACCESS_KEY`
4. Actions → `Docs to Obsidian` → **Run workflow** で初回の写しを作る
5. 各端末の Obsidian で空の Vault を作り、Remotely Save を入れる。接続先 S3 互換:
   Endpoint `https://d27afd2bc7f0a66b1275eb28d7b3d470.r2.cloudflarestorage.com`、Region `auto`、
   Bucket `pantops-docs`、鍵は手順2（端末用に**読み取り専用**のトークンを別に発行するとよい）。
   同期の方向は取得だけ（pull only）があればそれを選び、起動時の同期と自動同期の間隔（例: 5分）を設定する
   - S3 URL style は **Path-Style**
   - **Check は 403 になる**（トークンをこのバケットの読み取りだけに絞っているため）。同期は通るので、
     `Ctrl+P` → `Remotely Save: Start Sync` でファイルが届けばよい（2026-12-08 PC で確認）
   - Vault は OneDrive など他の同期サービスの中に置かない（二重の同期で競合する）
   - Obsidian 標準の「同期」（Obsidian Sync）は使わない

## 提供元の変化を見張る（`Upstream watch`）

`.github/workflows/upstream-watch.yml` が毎週月曜 00:17 UTC（日本時間 9:17）に `scripts/upstream-watch.mjs` を回す（OPS-002）。

- 見るもの: npm（app・worker・e2e の直接の依存のメジャーの遅れ・非推奨）、Node.js の保守終了、GitHub Actions のメジャー、
  Cloudflare の changelog（Workers・D1・Durable Objects・Pages・R2・cf）、Worker の互換日、人が書いた期限
- 知らせ方: label `upstream-watch` の issue 1件に今の状態を書き、**前回なかったものだけをコメントで足す**（GitHub の通知が届く）
- 受けた人・agent は、対応が要るものを task-list へ積む。見張る対象を変えるときは `scripts/upstream-watch.json` だけを直す
- 手元で見る: `node scripts/upstream-watch.mjs`（標準出力へ。GitHub には書かない）
- 見張りは CI を赤くしない。取りに行けなかった先は issue に書く

## 仕組みのファイル

```
.github/workflows/ci.yml               # develop以外のbranch・PRのtest / build / E2E / docs検査（deployなし）
.github/workflows/develop-preview.yml  # developのE2E → docs検査 / test / build / Pages preview
scripts/check-docs-links.mjs  # docs検査（リンク切れ・主要ファイル一覧・セッション記録のファイル名）
.github/workflows/pro-review.yml       # 手動のPro Review frontend更新
.github/workflows/docs-to-obsidian.yml # developのdocsをR2の docs専用バケットへ写す（Obsidian用）
.github/workflows/upstream-watch.yml   # 週1で提供元の変化を見て issue へ（OPS-002）
scripts/upstream-watch.mjs    # 上の中身。見張る対象は scripts/upstream-watch.json
scripts/migrate.sh            # D1 マイグレーション（センチネル方式・手動backend deploy用）
scripts/deploy.sh             # 手動デプロイ（migrate.sh を呼ぶ）
```
