# AGENTS.md — pantops（全agent共通の指示）

**pantops — 在庫とやることを、ひとつに。**

現場の仕事を、**みんなで同時に進めて、誰が・いつ・何をしたかが残る**スマホWebアプリ（PWA）（→ D-035・D-043）。

- **在庫管理**: 複数人で同時に棚卸、入出庫で動く理論在庫、在庫金額・前回比などの分析
- **業務管理**: スタッフを招待して、やること・定期の仕事・チェック表をリアルタイムに共有・管理
- **将来: HACCP などの記録**: 衛生管理のチェックを複数人でリアルタイムに行い、改ざんできない記録として残す
- 起点は飲食店の業務支援。ただし飲食に縛らず、小さなお店や個人にも使える形にする

迷ったら次を優先する: **シンプル（言葉と文字を少なく）**、**在庫とやることのひも付け**、
**記録の信頼性（消えない・あとから書き換えられない）**。

このファイルが Codex / Claude Code / その他の coding agent に**共通する指示の正本**です。
`CLAUDE.md` はこのファイルを読み込み、Claude Code 固有の差分だけを持ちます（→ D-029）。
共通ルールを `CLAUDE.md` や各 agent のユーザー設定（`~/.claude/` など）に書かないこと。
クラウドのセッションにはユーザー設定が無く、そこにだけ書いたルールは届きません。

## 読む順番（段階的に読む）

全部を最初に読まない。**段階1だけ読んで作業を始め、必要になったら段階2・3を読む。**

### 段階1 — 毎回読む（小さく保つ）

1. このファイル
2. `node scripts/status.mjs` — **今の状況の1枚**（完了以外のタスク・直近の作業と残件・古い文書の候補・文書の一覧と1行要約）。
   task-list・sessions・各文書を開く前にこれを見て、要る物だけ開く（DOC-006）
3. 状態を変えるとき・詳しく見るときだけ [`docs/quality-foundation/task-list.md`](docs/quality-foundation/task-list.md)（**状態の正本**）と
   [`docs/README.md`](docs/README.md)（正本の表・情報の優先順位）

文書を開く前に、先頭のプロパティ（`summary`・`status`）だけ読めば要否を判断できる（`head -12 <file>`）。

### 段階2 — 作業の種類に応じて読む

| 作業 | 読むもの |
|---|---|
| 既存タスクの続き | `docs/quality-foundation/tasks/<ID>.md` |
| 機能の追加・仕様変更 | 関係する現行仕様（`docs/README.md` の「現行仕様・設計」表）と [`docs/feature-checklist.md`](docs/feature-checklist.md) |
| 同期・WebSocket・DO | [`docs/sync-spec.md`](docs/sync-spec.md) と、このファイルの「同期の基本設計」 |
| 非機能（可用性・復旧・性能・保持・監視） | [`docs/non-functional.md`](docs/non-functional.md) |
| API・認可・D1 | [`docs/api-design.md`](docs/api-design.md)、[`docs/security-review.md`](docs/security-review.md)、`worker/migrations/` |
| 公開gate・release | [`docs/quality-foundation/web-release-readiness.md`](docs/quality-foundation/web-release-readiness.md)、[`docs/ci-cd.md`](docs/ci-cd.md) |
| 他のagentと並行作業 | [`docs/quality-foundation/working-agreement.md`](docs/quality-foundation/working-agreement.md) |
| 事故・ハマりどころ | [`docs/lessons.md`](docs/lessons.md)（1件1行） |
| 過去の判断の根拠 | `docs/quality-foundation/decisions/D-0xx.md` を直接開く（1件1ファイル）。題と状態の一覧は [`decisions.md`](docs/quality-foundation/decisions.md) |
| Google Play（A1） | `google-play-readiness.md`、`quality-scorecard.md`（どちらも `docs/quality-foundation/`） |
| テストを書く・直す・CI | [`docs/standards/testing.md`](docs/standards/testing.md)（関門は芯のテストと画面の最小確認だけ → D-069） |
| 品質の測定・採点・評価項目 | [`docs/health-assessment.md`](docs/health-assessment.md)（項目と配点の正本は `quality/rubric.json`） |
| Worker・DO・D1 を書く・直す | [`docs/standards/cloudflare.md`](docs/standards/cloudflare.md)（Cloudflare 公式のベストプラクティスから選んだ決まり） |
| 画面を足す・変える | [`docs/ux/design-principles.md`](docs/ux/design-principles.md)（設定と登録はモーダルではなくページ・中身が変わってもボタンの位置を動かさない・色とカードの決まり） |
| 業務管理（やること・定期・チェック表）の画面を変える | [`docs/task-mcp-map.md`](docs/task-mcp-map.md)（画面の操作と MCP の道具の対応・MCP 側で直すところ） |
| 機能を足す置き場所・リファクタリング | [`docs/standards/code-structure.md`](docs/standards/code-structure.md)（ルートと入口は組み立てだけ・関数の大きさ・移す／直す／型を付けるは別の commit → D-073） |

### 段階3 — 必要なときだけ探す（通読しない）

- [`docs/proposals.md`](docs/proposals.md) — 提案箱。該当する提案の見出しだけ読む
- 消した古い文書・記録 — git の履歴（`git log --diff-filter=D --name-only -- docs/`）。
  **クラウドのセッションは浅い clone** なので、古い履歴を探す前に `git fetch --unshallow origin` を実行する

## 技術スタック（現在）

| レイヤー | 技術 |
|---|---|
| フロントエンド | Vue 3 + Vite（PWA） |
| 同期 | Cloudflare Durable Objects + WebSocket |
| DB | Cloudflare D1（SQLite）— セッション・認証・店舗データ永続化 |
| 認証 | Bearer トークン（D1 管理） |
| ストレージ | localStorage（高速cache）＋ D1（認証・店舗・在庫・履歴を永続化。正は D1）＋ R2（品目の写真） |

- 型は TypeScript へ段階的に移した（→ D-073・TS-001 は 2026-12-14、残りの TS 化と大きいファイルの分割の REF-001 は 2026-12-24 に閉じた。残る JS は ESLint の設定が読む `shared/bugPatterns.mjs` だけ → [`REF-001.md`](docs/quality-foundation/tasks/REF-001.md)）。新しい製品コードは `.ts`／`<script setup lang="ts">` で、`strict`。
  新しい `.js`・`lang="ts"` の無い新しい SFC は `check-structure.mjs` が止める（今ある分は `scripts/js-baseline.json` → `docs/standards/code-structure.md`）。
  テスト・E2E・`scripts/` は JS のまま。tsconfig は `allowJs` を持たない（`.ts` から JS を読むと型の検査で止まる・2026-12-24）。外からの入力（HTTP・WebSocket・D1・localStorage）は `unknown` で受け、今ある検証で絞る。
  例外: 自分たちの migration で作った D1 の表の行は、列の型（`worker/src/d1Rows.ts`）を宣言して `.first<Row>()`・`.all<Row>()` で受ける（JSON の列の中身は `unknown`。User 2026-12-13）。
  明示の `any` と型の書き換え（`as`。`as const` は可）は使わない。lint で止まる（`shared/bugPatterns.mjs` の `typeRules`・2026-12-24。例外の扱いは D-073）。型の検査（`npm run typecheck`）は関門。build は型を見ない。Vue 3 `<script setup>` 記法で統一
- 構成: フロント = Cloudflare Pages ／ バックエンド = Cloudflare Worker + D1（すべて Cloudflare）
- Cloudflare Workers / Durable Objects / D1 の変更では、[`docs/standards/cloudflare.md`](docs/standards/cloudflare.md) と、実装時点の公式ドキュメント・利用可能な
  Cloudflare skills を確認する
- Cloudflare の CLI は **Wrangler 4**。cf（Cloudflare CLI）は docs とコマンドを調べるときだけ（`npx -y cf@1 docs search` など。
  `cf deploy`・`cf migrate`・`d1 migrations apply` は使わない → `docs/standards/cloudflare.md` の「道具」）

## 主要ファイル（入口だけ。全体は `app/src/` を見る）

```
app/src/
  App.vue                   # ルートコンポーネント・コールバック登録
  composables/
    useSync.ts              # WebSocket同期・全クライアント状態（ルームへ入る・出る・解散。中身は sync*.ts）
    syncConnect.ts          # ルームへの接続・届いたメッセージの振り分け・つなぎ直し（処理は sync*Msgs.ts・syncJoined.ts）
    useInventory.ts         # 在庫CRUD・localStorage永続化
    useConfig.ts            # 品目リスト・辞書・CSV取込
    useAuth.ts              # 認証・セッションAPI
    useStore.ts             # 店舗コード・D1連携
    useStoreFeed.ts         # 店の常時接続を受けて読み直す（SYNC-2）
    nav.ts                  # 画面の行き来（戻るは直前の画面へ・再読み込みはその画面のまま → D-068）
    importRecipes.ts        # 取込レシピ（読み方の保存・自動適用／CSV・Excel・PDF共通）
  components/
    SyncModal.vue           # ルーム（招待・参加者。参加者を押すとその人の変更履歴）
    ConfirmModal.vue        # 数量入力確認
    ChatModal.vue           # チャット
    ImportMapper.vue        # 列指定（問いを1つずつ→元データの上に色で対応を書く。PDF由来なら元の紙も出せる）
    ImportBuildPreview.vue  # 組み上がる棚卸カードの全画面プレビュー
    PdfGridSetup.vue        # PDFを表に均す画面（枚数を訊き、組んだ表を人がその場で直す）
    PdfPageViewer.vue       # PDFの描画・ページ送り・拡大（元の紙を見せる共通部品）
  utils/
    storageKeys.ts          # localStorageキー一元管理
    importText.ts           # 取込の文字の読み方（見出しの正規化・品目でない行の判定）
    pdfGrid.ts              # PDFのトークンを行×列の表へ（段組み・行の高さ・列の境界。以降はCSVと同じ経路）
worker/src/
  index.ts                  # Cloudflare Worker の入口（経路の表。店の経路は store*Routes.ts へ役目ごとに）
  routeTable.ts             # 経路の振り分けと型（上から順に最初に当たった経路・§16-9）
  RoomDO.ts                 # Durable Object（WS の受け口・HTTP・寿命。メッセージの処理は room*Msgs.ts・roomJoin.ts、操作ログは roomAudit.ts）
  StoreFeedDO.ts            # 店に1本の常時接続（「変わった」の知らせだけ・SYNC-2）
  storeHandler.ts           # 店舗データ・D1 クエリ（経路の入口。役目ごとのファイルを読み直して出す）
  authHandler.ts            # 店舗認証
shared/                     # App と Worker が同じく読む決まり（写しを2つ持たない）
  permissions.ts            # 権限の名前とまとまり
  taskRights.ts             # やることの完了・取り消し・直す権限
  configPatch.ts            # 設定の「変えたところだけ」を作る・重ねる
  ledgerHash.ts             # 記録の封の決まった形
  auditDigest.ts            # 完了した棚卸の操作ログの指紋（記録の封の鎖に入れる）
  itemId.ts                 # 品目の変わらない ID の決め方
  dateKey.ts                # 日付の文字（UTC・日本時間）を名前で選ぶ（生の toISOString().slice は lint で止める）
  wsMessage.ts              # WebSocket のメッセージの出入口（DO と useSync の送る・受けるはここを通す。ルーム→端末 RoomServerMsg・端末→ルーム RoomClientMsg・店の常時接続→端末 FeedServerMsg）
```

ここに載せたファイルの実在は `node scripts/check-docs-links.mjs` で検査する。
rename・削除したら同じcommitでこの一覧も直す。

## 作業の進め方

- **ブランチ**: 固定名を前提にせず、作業開始時に `git branch --show-current` で確認する
  （default branch は `develop`。`main` は 2026-09-19 で止めた古い版で、使わない → D-045）
- **共有タスク**: 着手前に `task-list.md` の状態を `進行中`、担当を自分にする。進行中・未着手・保留P0/P1の
  作業記録は `tasks/<ID>.md` へ。優先度・状態・担当は `task-list.md` だけに置く（詳細fileへ複製しない）
- 同じタスクを複数agentが同時に編集しない。ユーザーの既存差分を保持し、担当外の変更を巻き戻さない
- **完了時**: 検証結果を `tasks/<ID>.md` に、変更・検証・残件・次の一手を `docs/quality-foundation/sessions/` の新しいファイルに書く
- **現在の優先（2026-09-30 User → D-027）**: 機能の不足と実使用の不具合の修正を、公開gateより優先する。
  公開gateは廃止せず後回し。Stripe、trial、TWA、Google Play提出は保留
- **本番の不具合と掃除**: 毎日の `Ops report` が label `ops-report` の issue に、本番のエラーの件数と掃除（鮮度の警告・大きなファイル）を書く。
  エラーの中身は `node scripts/ops-report.mjs` で読む（鍵が要る。公開リポジトリなので issue に文面は書かない → `docs/ci-cd.md`）
- **提供元の変化**: 週1の `Upstream watch` が label `upstream-watch` の issue に知らせる（OPS-002・`docs/ci-cd.md`）。
  対応が要るものは task-list へ積む
- **コードの形**: ルートと入口（App.vue・Worker の `index.ts`）は組み立てだけ。新しい機能は新しいファイルに書く。
  移す・直す・型を付けるは別の commit。直すのは通ったところだけ（→ `docs/standards/code-structure.md`・D-073）
- **動きを変えるときは、足さずに今の動きへ作り直す**（User 2026-12-31）: 同じ動きの2回目以降の変更では、今ある仕組みを直すか置き換え、
  要らなくなった判定・CSS・テスト・文書を同じ依頼の中で消す。終わる前に「今の動きだけを、初めから作るならこの形か」を見直す
  （→ `docs/standards/code-structure.md`「動きを変えるとき」）
- **直す commit には元の SHA を書く（推奨）**: 前の commit の不具合を直すときは、本文に元の commit の SHA（7文字以上）を書く。
  本番の変更失敗率（CICD-02）はこれで直しを元の反映に結び付ける
- **品質の測定の基準を緩めない**: `quality/`（基準・受容・許可の一覧）と `scripts/health/`（採点）は、点を上げるために緩めない。
  緩める変更（項目・配点・閾値・受容・許可の追加）は User の承認を得て、commit に書く（→ D-072・`docs/health-assessment.md`）
- **新機能・仕様変更**: [`docs/feature-checklist.md`](docs/feature-checklist.md)（共通DoD）でセルフチェックしてから完了とする。
  N/A 項目は理由を一言残す
- **設計判断・仕様提案**: [`docs/proposals.md`](docs/proposals.md)（提案箱）の先頭に、テンプレに従って追記する。
  **採否は User が承認する**（PMセッションは置かない → D-030）。User が会話で依頼・承認した仕様は採用済みとして、
  同じタスクで恒久docs（仕様書・設計書）へ反映する。User が明示していない設計判断だけを提案箱で承認待ちにする。
  `docs/quality-foundation/` の共有作業記録と、実装に合わせる鮮度修正（D-028）は直接更新してよい
- **文書の同期**: API、DB、認可、動作、運用を変えたら、関連する現行文書も同じタスクで更新する（→ D-028）。
  `worker/src/constants.ts` にある値を文書に書くときは、数のすぐ後に定数の名前を添える（例: 5,000件（`MAX_AUDIT_LOG`）。
  公開する規約やポリシーは `<!-- MAX_AUDIT_LOG -->`）。`check-docs-links.mjs` が値と照らし、合わないと CI が落ちる
- **文書の先頭プロパティ**（DOC-006）: `docs/` の文書（sessions・tasks・research を除く）は先頭に
  `summary`（1行）・`status`（現行／規範／索引／将来設計／記録／保留／下書き）を持つ。
  現行の文書は `covers`（説明しているコードのパス）と `reviewed`（中身をコードと突き合わせた日）も持つ。
  `covers` のコードが `reviewed` より後に変わると「古い候補」になる（`node scripts/status.mjs`、CI の警告）。
  タスクも見る: 進行中なのに作業記録が30日動いていない・task-list に行が無い作業記録・本番に出た版の「更新待ち」・
  ずれた行番号の参照（行番号ではなく関数名で書く）。完了したタスクの作業記録は消す（残すなら `status: 記録`）
  文書を直したら、または確かめて直す必要が無ければ、`reviewed` を今日にする。新しい文書を作ったら同じ形で書く。
  鮮度は `reviewed` だけに書く（本文に「最終更新:」を書かない。2か所あると食い違う）
- 役目を終えた文書・記録は残さず消す（git の履歴で読める）。リンクも同じcommitで外す。
  消す前に、残すべき事故・ハマりどころは [`docs/lessons.md`](docs/lessons.md) へ1行で移す

## コミット前の検証

実行していない test を成功と報告しない。報告には対象 commit と command を残す。

**ふだんの流れ（User 2026-12-28「すぐに反映して実機で確かめたい」）**: 変えたら `node scripts/verify.mjs` → commit → push →
`node scripts/wait-ci.mjs`。verify は変えた所に関係する検査だけを並べて回す（check-* は毎回・app か shared を触ったら
app の lint・typecheck・build・関係するテスト・worker か shared なら worker の lint・typecheck・関係するテスト。数十秒）。
全部の検査は CI の関門が回し、通らなければ画面は出ない。wait-ci は CI が終わったらすぐ workflow ごとに1行で返す（決め打ちで待たない）。
小さい修正もまとめずに1つずつ出してよい。session の記録は push ごとではなく、依頼が終わったときに1つ。
下の個々の検査は verify が何を回すかの説明。大きく変えたとき・迷ったときは `node scripts/verify.mjs --all`。

- `cd app && npm run build` — 必ず実行
- 変更した側のtest: `cd app && npm run test:gate` ／ `cd worker && npm test`（どちらも先に lint を回す。推奨の規則もエラー → `docs/standards/testing.md`）
  （画面のテストは `cd app && npm run test:ui`。関門ではない → D-069・`docs/standards/testing.md`）
- TS を触ったら: `app/` と `worker/` で `npm run typecheck`（関門）。中身は4つで、どれも抜かない:
  画面（`vue-tsc --noEmit`）と Web Worker（`app/src/workers/` の tsconfig）は app で、Cloudflare Worker（`wrangler types` の型で `tsc --noEmit`）と shared だけの設定は worker で回す（shared には `package.json` が無い）。
  `wrangler.toml` を変えたら `cd worker && npx wrangler types` で `worker-configuration.d.ts` を作り直す（古いと `--check` が落ちる）。
  ソースを改名するときは、検査・実行の設定・台帳・現行の文書が指すパスを同じ commit で直す
- API の経路を足した・消した: `node scripts/check-api-contract.mjs`（画面が呼ぶ経路が Worker に全部あるか）。
  Worker の経路が `docs/api-design.md` に全部載っているかは `check-docs-links.mjs` が見る。
  経路を足したら `quality/authz-cases.json` に書き、書いた名前のテストも書く（CI の `check-ledgers.mjs` が Worker のテストの結果と照らして止める）
- docsを触ったら: `node scripts/check-docs-links.mjs`（相対リンク切れ・主要ファイル一覧の実在）
- コードを触ったら: `node scripts/check-structure.mjs`（関門）。新しいファイルは500行まで。
  もう大きいファイル（`scripts/structure-baseline.json`）は増やさない。足すときは役目ごとに別のファイルへ分ける。
  減らしたら `--update` で記録を下げて同じ commit に入れる。shared/ は app・worker を読まず、app と worker は互いを読まない。
  どうしても増やすときは記録を手で上げ、理由を commit に書く。
  app/src・worker/src・shared の新しい `.js`・`lang="ts"` の無い新しい SFC は止まる。TS へ移したら `--update` で `scripts/js-baseline.json` から外す
- 毎回: `node scripts/check-rules.mjs`（関門・数秒）。lint・テストで見ていない決まり（version と lockfile・docs の先頭プロパティと「最終更新:」・
  commit の model の ID・wrangler.toml・Worker の CREATE・関門の E2E の waitForTimeout）。一覧と強制の割合は `quality/must-rules.json`（HARN-02）
- 毎回: `node scripts/check-leftovers.mjs`（関門・数秒）。古いモック・どの製品のコードも読まないファイル・どこにも出てこない export を止める。
  verify は、直近7日に3回以上変えたファイルに「見直し」の1行を出す（→ `docs/standards/code-structure.md`「動きを変えるとき」）
- 画面を変えたら: `cd e2e && npm run shots`（関門ではない）。ローカルの Worker とアプリで主要な画面を撮り、
  `e2e/.shots/*.png` を見てから push する。開いたときのブラウザのエラーは `e2e/.shots/summary.md`（例外があれば落ちる）。
  画面を足したら `e2e/shots/screens.spec.js` の一覧に1行足す
- E2E: `cd e2e && npm ci && npm run test:gate`（core＋smoke。ローカルWorker=Miniflare＋ブラウザ。本番D1に触れない。詳細 `docs/standards/testing.md`）
  - 根幹（記録・認証・権限・同期のプロトコル）だけなら `npm run test:core`。画面を通さないので UI を変えても直さない。
    API・D1・RoomDO の約束を変えたら、`e2e/tests/core/` も同じタスクで直す
  - 手元（Windows）で E2E が起動しないときは CI を正とする
- CI: develop以外のbranchとPRで `.github/workflows/ci.yml` が関門（芯のunit・build・E2E core＋smoke・docs検査）を回し、
  画面のテストは push では回さず、`ui-nightly.yml` が毎晩 develop で回す（D-077）。`develop` へのpushでは `develop-preview.yml` が関門を先に回し、通らなければ画面を出さない
- **push したら CI の結果を確かめてから session を終える（`node scripts/wait-ci.mjs`）。関門が赤なら、新しい作業より先に直す**

## バージョン（D-026・D-065）

- **version を上げるのは Claude Code だけ**（D-065）。Codex は version（`app/package.json`・lockfile）を触らない。
  Codex の変更のビルドは commit SHA で区別する
- Claude Code は `app/package.json` の `version` を**変更を push するたびに上げる**。
  上げ幅: 修正・微調整・docsのみ = patch ／ まとまった機能・仕様変更 = minor
- **上げる前に必ず `git fetch origin develop` して、origin の値を見てから +1 する。**
  複数セッションが同時に上げると採番が衝突し、値が同じだと merge で競合すらしない（D-025 の背景）
- lockfile の自アプリ情報2箇所（先頭と `packages.""`）も同じ値へ合わせる
- どのビルドかは commit SHA が示す（画面に `v0.97.1 (ff708a6)` の形で出る）

## デプロイ・権限

- deploy、DB migration 適用、commit、push は明示依頼なしに行わない（Claude Code の `develop` push だけ例外 → `CLAUDE.md`）
- **本番の画面（develop・自動）**: `.github/workflows/develop-preview.yml`。`develop` へ push → 関門（E2E core＋smoke →
  Worker/App の芯のtest → 本番Workerとの経路の突き合わせ）→ App build → Pages（`https://develop.inventory-app-c40.pages.dev`）。
  **develop の画面は本番として使っている。push はそのまま利用者に届く**（D-069）。D1・Worker は変更しない
- **本番 Worker（手動ボタン）**: `.github/workflows/production-backend.yml`。step=preflight → step=apply・
  confirm=`APPLY-PRODUCTION`。押すのは User（セッションからは起動不可）。本番の画面が呼ぶ経路が無いと止まり、
  apply が終わると同じ commit の画面を続けて出す
- API の経路や table を消すのは、それを呼ばない画面が本番に出たのを確かめてから（D-069）
- **本番フロント**: 自動workflowなし。公開判定は `web-release-readiness.md` を正とする
- `./scripts/deploy.sh`（`backend` / `frontend`）は手動・要事前確認。Pages branch、Wrangler版、rollbackは
  WEB-001で未確定のため、production手順としてそのまま実行しない
- フロントは `VITE_SYNC_WORKER_URL` をビルド時に埋め込む（ローカルビルド→`wrangler pages deploy`）
- Web release判定は `web-release-readiness.md` を正とする。Google Play release判定では
  `quality-scorecard.md` を双方が独立採点し、低い方の点数を採用する

## 同期の基本設計（バグ調査時の参照用）

- `shopCode` = 店舗コード = DO ルームID（統一）
- `sessionId` で新旧セッションを区別（新規 = ID変化、再開 = ID同一）
- ゲスト参加時は**必ずホストの品目リスト・在庫に揃える**（ローカルを上書き）
- `hostToken` = DO が発行・localStorage に保存・再接続時に検証
- オフラインマージは品目ごと: 相手の変更はルームの版 `rev`、自分の変更は `updatedAt`（serverNow）で見る（SYNC-005）

詳細は [`docs/sync-spec.md`](docs/sync-spec.md)。

## セッション記録の運用（D-033）

- 記録は**1件1ファイル**で `docs/quality-foundation/sessions/YYYY-MM-DD-HHMM-<slug>.md`（UTC）に足す。
  書き方は [`sessions/README.md`](docs/quality-foundation/sessions/README.md)
- 既存のファイルは書き換えない。`session-log.md`・月別archive は 2026-12-06 に消した
- 1件は再開に必要な事実だけ（User の依頼、原因、変更、検証、version、残件）。会話の全文を書かない
- 全セッションが同じ行を書き換えるファイルは `app/package.json` の version だけが残っている（D-026）
