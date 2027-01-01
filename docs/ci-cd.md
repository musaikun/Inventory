---
summary: workflow 12本の役目・関門の中身・画面とWorkerの版合わせ・docs の Obsidian 同期・提供元の見張り・運用の報告
status: 現行
covers:
  - .github/workflows/ci.yml
  - .github/workflows/develop-preview.yml
  - .github/workflows/production-backend.yml
  - .github/workflows/pro-review.yml
  - .github/workflows/health-check.yml
  - .github/workflows/docs-to-obsidian.yml
  - .github/workflows/upstream-watch.yml
  - .github/workflows/ops-report.yml
  - .github/workflows/quality-measure.yml
  - .github/workflows/gate-watch.yml
  - .github/workflows/quality-weekly.yml
  - .github/workflows/ui-nightly.yml
reviewed: 2027-01-01
---

# CI/CD

実行内容の正本は `.github/workflows/*.yml`。ここは役目と約束だけを書く（2026-12-10 に workflow と照合）。
公開の判定（Google Play など）は [Web公開準備](quality-foundation/web-release-readiness.md)。

## workflow の一覧

| workflow | いつ | すること | 反映先 |
|---|---|---|---|
| `CI`（`ci.yml`） | develop 以外の push・PR・手動 | 関門（worker・app・e2e・docs）。deploy・secrets なし | — |
| `Develop Pages Preview`（`develop-preview.yml`） | develop へ push・手動 | 関門 → 本番 Worker との経路の突き合わせ → build 済みの `app/dist` を Pages へ。**利用者が使う本番の画面**（D-069） | `develop.inventory-app-c40.pages.dev` |
| `Production Backend`（`production-backend.yml`） | 手動だけ（User が押す。セッションからは起動不可） | `step=preflight`（読むだけ）→ `step=apply`・`confirm=APPLY-PRODUCTION`・branch=develop のときだけ D1 migration（`scripts/migrate.sh`）→ 本番 Worker deploy → 同じ commit の画面を出す | Worker `inventory-sync`・D1 `inventory-store` |
| `Pro Review Pages`（`pro-review.yml`） | develop の関門（`Develop Pages Preview`）が成功した後・Production Backend の apply の後・手動 | 関門を通った commit を検証用 D1 migration → 検証用 Worker → Pro build → Access で守った Pages。テストは関門で済んでいるので回さない（手動の回だけ回す → D-077） | `pro-review.inventory-app-pro-review.pages.dev`（本番と分離 → D-018） |
| `Worker Health Check`（`health-check.yml`） | 6時間ごと・手動 | 公開中の Worker を外から確かめる。落ちたら run が失敗し、それが知らせになる | 読むだけ |
| `Docs to Obsidian`（`docs-to-obsidian.yml`） | develop で docs が変わったとき・本番 Worker の更新（`Production Backend` の成功）の後・手動 | docs を R2 の docs 専用バケットへ写す（下） | R2 `pantops-docs` |
| `Upstream watch`（`upstream-watch.yml`） | 毎週月曜・手動 | 提供元の変化を issue へ（下） | issue |
| `Ops report`（`ops-report.yml`） | 毎日・手動 | 本番のエラーの件数と掃除（鮮度の警告・大きなファイル）を issue へ（下） | issue |
| `Gate watch`（`gate-watch.yml`） | develop へ push・8時間ごと・手動（trial） | 関門を決めるファイルを変えた commit を issue へ（事後検知・CICD-01。下） | issue |
| `Quality measure`（`quality-measure.yml`） | 毎日・手動・関門が通った後（その日にまだ測っていなければ） | 品質の測定（HEALTH-001）。develop の HEAD を採点し、結果を R2 の `health/` へ、点と件数を issue へ（下）。採点の前にバケットの `STATUS.md` の見出し（`# 状況` の行）を読む（KM-06: Obsidian への同期が最後の docs の変更まで届いたか）。本番の重大なエラーの要約（OBS-02）は鍵 `OPS_READ_KEY` を渡した別の step で読み、指紋と数だけを採点に渡す | R2 `pantops-docs/health/`・issue |
| `UI tests (nightly, not a gate)`（`ui-nightly.yml`） | 毎日 05:17 JST・手動 | 画面のテスト（下の表の最後の行）と、棚卸の同期のでたらめ操作テスト（新しい種）を develop で1回。前の回から develop が変わっていなければ回さない。落ちたら run が赤（関門ではない → D-069・D-077） | — |
| `Quality weekly`（`quality-weekly.yml`） | 毎週月曜・手動・その仕組みを変えた push | 重い測定（カバレッジ・axe・WebKit・Lighthouse・同期の時間）をローカルの Worker とアプリで回し、artifact に置く。日次の測定が読む（下） | artifact |

- `main` への push でも `CI`（`ci.yml`。develop 以外の push で回る）の検査は動くが、deploy はしない。`main` は 2026-09-19 で止めた古い版で、使わない（D-045）
- 連続 push は古い実行を取り消す（`concurrency`）。取り消し（cancelled）は失敗ではない
- Actions の使用時間を見て回し方を決める（D-077）。公開のうちは無料だが、private にすると月の枠（Free 2,000分）を job ごとに分の切り上げで数える。
  push ごとに回すのは関門だけにし、何も止めないもの（画面のテスト）は毎晩、関門と同じテストは繰り返さない
- **develop の画面は本番 Worker・本番 D1 を見る**。試しの操作は本番に書かれるので、実機の試しはテスト用の店舗コードで行う。
  backend まで分けた確認は Pro Review（[`pro-review-runbook.md`](quality-foundation/pro-review-runbook.md)）

## 関門の中身（D-069・[テストの基準](standards/testing.md)）

develop-preview は `e2e`・`worker-unit`・`app-unit`・`app-build` を同時に回し、全部通ったときだけ `deploy` が出す
（push から画面まで2分前後）。`ci.yml`・`production-backend.yml`・`pro-review.yml` も同じ中身（Node 24）。

| 対象 | 実行 | 関門 | 範囲 |
|---|---|---|---|
| Worker | `worker`: `npm ci` → `npm test` | ○ | 先に ESLint（`no-undef`・推奨の規則・過去の不具合の型。`worker/`・`shared/`）。Vitest 全部（`test/apiContract.test.js` で同じ作業ツリーの画面と経路も突き合わせ） |
| Worker の型 | `worker`: `npm run typecheck` | ○ | `wrangler types --check`（`worker-configuration.d.ts` が wrangler.toml と合うか）→ Cloudflare Worker の `tsc --noEmit`（DOM の型なし）→ shared だけの `tsc --noEmit`（どちらの実行環境の型も無し）。TS-001 段階0c から（D-073） |
| App（芯） | `app`: `npm run test:gate` → `npm run build` | ○ | 先に ESLint（`no-undef`・推奨の規則・過去の不具合の型）。`src/components/**` と `src/App.*.test.js` を除く Vitest と本番 build |
| App の型 | `app`: `npm run typecheck` | ○ | 画面の `vue-tsc --noEmit`（`.ts`・`<script lang="ts">`・template）と Web Worker（`src/workers/`）の `tsc --noEmit`。build は型を見ないので別に回す。JS は読まない（`allowJs` なし。`.ts` から JS を読むと止まる） |
| E2E | `e2e`: `npm run test:gate` | ○ | `tests/core/`（画面なしで HTTP・WS。記録・認証・権限・同期）と `tests/smoke.spec.js`（起動・登録→棚卸完了→別端末ログイン）。ローカル Worker（Miniflare）で毎回まっさらな D1。Worker の変数は本番と同じ（`CONFIG_SPLIT=dual`。違ってよいのは `quality/e2e-config-allow.json` だけ → QA-08）。続けて `test:split` が `capacity.spec.js` だけを `CONFIG_SPLIT=on` で回す |
| docs | `node scripts/check-docs-links.mjs` | ○ | リンク切れ（見出しへのリンクも）・文書の数値と `constants.ts`（数のすぐ後に定数の名前があるもの）・Worker の経路が api-design に全部載っているか・主要ファイル一覧・セッション記録のファイル名。`ci.yml` では鮮度（`status.mjs --check`。文書の古い候補・止まった進行中・残った作業記録・本番済みの「更新待ち」・ずれた行番号・D-072 からの「結果」の無い判断）も警告だけで出す。本番の commit は `gh` で Production Backend の最後の apply から読む（`actions: read`） |
| コードの形 | `node scripts/check-structure.mjs`（docs job と Worker の job） | ○ | 新しいファイルは500行まで。記録済みの大きなファイル（`scripts/structure-baseline.json`）は増やさない・減ったら記録も下げる。依存の向き（shared は app・worker を読まない、app と worker は互いを読まない。test は除く）（HARN-001） |
| 決まり | `node scripts/check-rules.mjs`（ci の docs job・develop-preview の関門） | ○ | lint・テストで見ていない決まり: version と lockfile・docs の先頭プロパティと本文の「最終更新:」・最後の commit に model の ID が無い・wrangler.toml（nodejs_compat・observability・DO は SQLite）・Worker で CREATE しない・関門の E2E で waitForTimeout を使わない（HARN-02） |
| 残りかす | `node scripts/check-leftovers.mjs`（ci の docs job・develop-preview の関門） | ○ | 古いモック（vi.mock が相手にもう無い名前を返す）・どの製品のコードも読まないファイル・どこにも出てこない export（User 2027-01-01 → `docs/standards/code-structure.md`「動きを変えるとき」）。数えるだけの残りは CODE-04 |
| 認可・データの台帳 | `node scripts/check-ledgers.mjs <結果>`（Worker の job。`npm test` の vitest の JSON を読む。テストは増やさない） | ○ | `quality/authz-cases.json`・`data-cases.json` に書いたテストが実在して通るか・照合先（Worker の全経路・RoomDO のメッセージ・取り消し）が台帳に全部あるか。日次の G-SEC-4 を待たずに push で止める（HEALTH-001） |
| 品質の測定 | `scripts/health/check-rubric.mjs`・`check-skips.mjs`・`node --test scripts/health/*.test.mjs`（develop-preview の Worker の job・ci の docs job だけ） | ○ | 基準そのものの検査・採点のテスト・関門のテストを黙って止めていないか（`.skip`・`.only`・`fixme`・`test.fail`・`xit`。許すものは `quality/test-skips.json` に理由と期限）。数秒（HEALTH-001・QA-09） |
| 画面のテスト | `ui-nightly.yml`: `npm run test:ui`・`E2E_UI_ONLY=1 npx playwright test` | × | push では回さない（毎晩 develop で1回 → D-077）。何も止めない。落ちたら定時の run が赤になり、直すか消すかを決める。画面を変えた session は手元で `cd app && npm run test:ui` を回す |

- E2E はローカル Worker で回す。本番・Pro Review の Worker/D1/DO は通さない。公開 URL への自動 smoke・自動 rollback は無い
- ブラウザを入れる step は `timeout-minutes: 8`（apt の取得元が遅いと止まる。打ち切られたら re-run）
- その前に Microsoft の apt の取得元を外す（packages.microsoft.com が 403 を返すと `apt-get update` ごと落ちる。ブラウザの部品は Ubuntu の取得元から入る）
- 速さのため: migration はつないで1回で当てる（`e2e/scripts/start-worker.sh`）、前提の SQL は `node:sqlite` で直接流す、
  ブラウザは `~/.cache/ms-playwright` をキャッシュする
- **test に効く環境変数を job 全体の env に置かない**（build・deploy に要るものはその step だけ。→ [lessons](lessons.md)）

## 画面と Worker の版をそろえる（D-069）

画面（develop-preview）と Worker（Production Backend）は別々に出る。2026-12-05、画面の deploy が止まっているあいだに
Worker から経路を消し、本番の申し送りが壊れた。`scripts/check-api-contract.mjs` で次の3つを守る。

- Production Backend は、本番に出ている画面（develop-preview の最後の成功 commit）が呼ぶ経路が全部あるときだけ進む（preflight でも確かめる）
- Production Backend は、Worker に配る依存に受容の外の critical・high が無く（G-SEC-2）、データを失う migration に台帳と検証テストがある（G-DATA-1）ときだけ進む
  （`node scripts/health/preflight.mjs`。DROP・DELETE・RENAME を含む migration を足すときは `quality/migration-ledger.json` に1件書く → `docs/health-assessment.md`）
- develop-preview は、本番に出ている Worker（Production Backend の最後の apply 成功 commit。run 名に `apply`）に、
  これから出す画面が呼ぶ経路が全部あるときだけ画面を出す。apply の記録が無いうちは warning で通す
- apply が終わると同じ commit の develop-preview を起動する

経路は形だけを見る（method・認証は見ない）。画面側は呼び出しに直接書いた文字列だけを拾う（変数経由は見落とす）。
経路や table を消すのは、それを呼ばない画面が本番に出たのを確かめてから。

## Worker の死活確認（`Worker Health Check`）

画面から見た障害は、原因が何でも `Failed to fetch` になる（CORS ヘッダーの無い応答をブラウザが読めないため）。
Worker が消えても（2026-09-18 Pro Review）、許可 origin がずれても（2026-08-28 本番）同じに見え、開くまで気付けなかった。
`scripts/health-check.sh` を定期で回す。secrets は使わない。1つでも欠ければ失敗:

1. 本番・Pro Review の `/health` が 200
2. 許可 origin への preflight に `Access-Control-Allow-Origin` が返る
3. 許可していない origin には返らない

手元: `./scripts/health-check.sh`（対象の差し替え: `PRO_REVIEW_WORKER=https://… ./scripts/health-check.sh`）

## 手で出す script（使わない）

`scripts/deploy.sh`（`backend`／`frontend`）は手動の古い経路。本番の backend は Production Backend だけ、画面は develop-preview だけで出す。
`scripts/migrate.sh` は Production Backend の apply が呼ぶ（schema sentinel 方式。`wrangler d1 migrations list` の結果は使わない）。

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

`health/` は品質の測定の結果の置き場（`Quality measure` が `rclone copy` で書く）。この workflow の `sync` は `--exclude 'health/**'` で消さない

## 提供元の変化を見張る（`Upstream watch`）

`.github/workflows/upstream-watch.yml` が毎週月曜 00:17 UTC（日本時間 9:17）に `scripts/upstream-watch.mjs` を回す（OPS-002）。

- 見るもの: npm（app・worker・e2e の直接の依存のメジャーの遅れ・非推奨）、Node.js の保守終了、GitHub Actions のメジャー、
  Cloudflare の changelog（Workers・D1・Durable Objects・Pages・R2・cf）、Worker の互換日、人が書いた期限
- 知らせ方: label `upstream-watch` の issue 1件に今の状態を書き、**前回なかったものだけをコメントで足す**（GitHub の通知が届く）
- 受けた人・agent は、対応が要るものを task-list へ積む。見張る対象を変えるときは `scripts/upstream-watch.json` だけを直す
- 手元で見る: `node scripts/upstream-watch.mjs`（標準出力へ。GitHub には書かない）
- 見張りは CI を赤くしない。取りに行けなかった先は issue に書く

## 運用の報告（`Ops report`）

`.github/workflows/ops-report.yml` が毎日 22:43 UTC（日本時間 7:43）に `scripts/ops-report.mjs --issue` を回す（HARN-001）。

- 書くもの: label `ops-report` の issue 1件に、本番のエラー（直近7日）の**件数**と、掃除（`status.mjs --check` の警告・
  500行を超えるファイルの上位10）。**新しいエラーが出た日だけコメントを足す**（GitHub の通知が届く）
- **リポジトリは公開**なので、issue・job summary にエラーの文面・場所・版は書かない（エラーの記録は運営だけが読む → D-057）
- 中身を読む: `node scripts/ops-report.mjs`。Worker の `GET /ops/errors` を鍵付きで読む（`docs/api-design.md`）。
  鍵は環境変数 `OPS_READ_KEY`、クラウドのセッションではネットワークの秘密（host `inventory-sync.yuya-takaki.workers.dev`・
  header `X-Ops-Key`。proxy が足すので AI は値を見ない）。`scripts/errors.sh`（wrangler で本番 D1 を直接読む）も残す
- 鍵の置き場所（User が1回だけ）:
  1. 32文字以上の推測できない値を作る（例: パスワード管理アプリで生成）
  2. GitHub → Settings → Secrets and variables → Actions に `OPS_READ_KEY` として入れる
  3. `Production Backend` の apply を押す（同じ値を Worker の secret に入れる。無ければ口は 404 のまま）
  4. クラウドのセッションで読むなら、同じ値をその環境のネットワークの秘密に入れる
- 鍵が無い・読めない日も CI を赤くしない（issue に「読めない」と書く）

## 品質の測定（`Quality measure`）

`.github/workflows/quality-measure.yml` が毎日 21:41 UTC（日本時間 6:41）に `scripts/health/run.mjs --issue` を回す（HEALTH-001・D-072）。
決まりは [`health-assessment.md`](health-assessment.md)。

- 集める → 採点 → `latest.json`・`runs/<日付>.json`・`HEALTH.md` を R2 の `pantops-docs/health/` へ（Obsidian で読む）。鍵が無ければ置かずに緑で終わる
- label `health` の issue 1件に、総合の点・領域の点・ゲートの状態・不合格の項目 ID・未確認の件数だけを書く（中身は書かない → D-057）。
  本文の末尾の隠しコメントに前回の点・ゲート・課題の ID を残し、次の回で比べる（`trend.mjs`）。**総合が1点以上下がった・合格のゲートが落ちた・新しい課題が出た日だけコメントを足す**（通知が届く）
- ゲートの不合格と、致命・高の項目の不合格は、label `health-finding` の issue を1件ずつ立てる（題 `品質の課題 <ID>: <項目名>`）。
  正常に測れた回に2回続けて見えなければ閉じ、再発したら同じ issue を開き直す
- 読むだけ（`contents: read`・`actions: read`・`security-events: read`（CodeQL の alert）。`issues: write` は job だけ）。本番の D1・Worker・画面に書かず、commit もしない。
  本番は公開の URL を外から読むだけ（画面のヘッダ・Worker の CORS の preflight・規約の URL。`collect-prod.mjs`）
- gitleaks（全履歴・`--redact`）と actionlint は、版を固定して `go install` で入れる（Go の checksum DB で中身を確かめる）。版を上げるのは workflow の1行
- GitHub secret scanning の開いた alert（SEC-09.alerts）は、読み取りだけの鍵 `SECRET_SCAN_READ_TOKEN` を渡した別の step で読み、件数・番号・種類だけを採点に渡す（`secretAlerts.mjs`）。
  鍵の置き場所（User が1回だけ）: GitHub の Settings → Developer settings → Fine-grained tokens で、Repository access をこのリポジトリだけ・
  Permissions を Secret scanning alerts: Read-only だけにして作り、このリポジトリの Settings → Secrets and variables → Actions に `SECRET_SCAN_READ_TOKEN` として入れる。
  期限が切れたら作り直す（切れた日から SEC-09 は unknown）
- 点が低くても run は赤くしない。赤は「測れなかった」（基準の検査の失敗・採点の script の失敗）
- GitHub の定時は遅れたり飛ばされたりする（2026-12-10 の初回は来なかった）。関門（Develop Pages Preview）が通った後にも起き、その日（UTC）にまだ測っていなければ、関門が通った commit を測る

## 品質の週1の測定（`Quality weekly`）

`.github/workflows/quality-weekly.yml` が毎週日曜 20:23 UTC（日本時間 月曜 5:23）に、重い測定をまとめて回す（HEALTH-001 Phase 3）。

- 芯の分岐カバレッジ（QA-03。`quality/core-files.json`）・主要な画面の axe（UX-01。`npm run shots`）・WebKit の smoke（UX-06）・
  Lighthouse（PERF-02。モバイル・3回の中央値）・同期の往復時間（PERF-03）
- ローカルの Worker（Miniflare）とアプリに当てる。本番に触れない。secrets を使わない（`contents: read` だけ）
- 結果は `scripts/health/weekly.mjs assemble` が件数・点・ID だけの証拠にし、artifact `weekly-evidence`（14日）に置く。
  日次の `Quality measure` が最後の成功の run から読む（8日を超えれば未確認）
- 1つの測定が落ちても止めず、その部分を「検査の失敗」の証拠にする。workflow・`weekly.mjs`・`e2e/perf/` などを変えた push でも回る

## 関門の定義の変更を知らせる（`Gate watch`）

`.github/workflows/gate-watch.yml` が develop への push のたびと8時間ごとに `scripts/health/gate-watch.mjs` を回す（CICD-01 ②・G-CHG-1・D-072）。

- 関門を決めるファイル（`scripts/health/gate-files.mjs` の一覧: workflow・scripts・`quality/`・E2E の設定と core・lint とテストの設定・package.json の scripts の欄）を変えた commit を、
  label `gate-change` の issue にコメントで足す（GitHub の通知が届く）。止めはしない（develop への push は止めない → D-072）
- 中身を見て、関門が弱まっていないか（テストを外す・基準を緩める・検査を飛ばす）を人が確かめる
- 四半期に1回、手動で `trial` を選んで起動し、試しの入力（架空の変更。develop に push しない）で通知まで届くかを確かめる
- 品質の測定が、検知器の最後の成功（2日以内）・変更から24時間以内の通知・試しの記録（100日以内）を照らす

## 仕組みのファイル

```
.github/workflows/*.yml        # 上の12本
scripts/check-api-contract.mjs # 画面が呼ぶ経路が Worker に全部あるか
scripts/check-docs-links.mjs   # docs 検査
scripts/check-structure.mjs    # ファイルの行数の上限・依存の向き（HARN-001）
scripts/check-rules.mjs        # lint・テストで見ていない決まり（HARN-02・quality/must-rules.json）
scripts/check-leftovers.mjs    # 残りかす（古いモック・読まれないファイル・使われない export）
scripts/ops-report.mjs         # 運用の報告（本番のエラー・掃除。HARN-001）
scripts/structure-baseline.json # 上限を超えている既存ファイルの今の行数（増やさない）
scripts/status.mjs             # 状況の1枚・鮮度の検査（DOC-006）
scripts/health-check.sh        # 死活確認
scripts/preflight-prod.sh      # 本番 D1 の読むだけ確認（Production Backend の preflight）
scripts/migrate.sh             # D1 migration（sentinel 方式）
scripts/upstream-watch.mjs     # 提供元の見張り。対象は scripts/upstream-watch.json
scripts/health/                # 品質の測定（集める・採点・表示。HEALTH-001）
```
