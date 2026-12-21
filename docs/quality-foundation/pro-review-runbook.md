---
summary: Pro 機能確認用の分離環境（Pro Review）の手順
status: 現行
covers:
  - .github/workflows/pro-review.yml
reviewed: 2026-12-21
---

# Pro Review分離環境

照合: 2026-12-20（`.github/workflows/pro-review.yml`・`worker/wrangler.toml` の `env.pro_review`）
対象: `CI-001` / `PLAY-004`

## 現在の稼働状態

- **`develop` の関門（`Develop Pages Preview`）が通るたびに自動で追随する**（D1 の未適用 migration → 専用 Worker → Pages を1つの run で）。
  テストは関門が同じ commit で済ませているので、この run では回さない（D-077）
  どの commit が出ているかは Actions の `Pro Review Pages` の最後の成功 run で見る
- 固定URL: `https://pro-review.inventory-app-pro-review.pages.dev`（Cloudflare Access で保護。未認証は login へ `302`）
- 専用 Worker の死活と CORS は `Worker Health Check` が6時間ごとに確かめる
- 専用D1 はテスト店舗だけ（`PRO REVIEW TEST`・`plan=pro`）。PIN は repository へ記録しない
- Access 配下でも manifest へ認証 cookie を送るため、Pro Review build だけ
  `<link rel=manifest ... crossorigin=use-credentials>` を生成する
- Pages の Preview は既定で `X-Robots-Tag: noindex`。ログイン後の header の目視は User 実機確認として残す

## Worker が消える（`Failed to fetch`）

症状: Pro Review の画面がすべて `Failed to fetch`。`https://inventory-sync-pro-review.yuya-takaki.workers.dev/health` が
**本文の無い Cloudflare の 404**（CORS ヘッダーも無い）を返す＝Worker の script がそのホストに載っていない。

- 2026-09-18、2026-09-30、2026-10-01 に発生。死活確認（`health-check.yml`・6時間ごと）が **22時台（UTC）だけ失敗**し、
  その日の昼の deploy 直後は成功している。日中の deploy のあと、夜までのどこかで消えている（毎日同じ頃の可能性）。
- リポジトリと Claude の Routines には、Worker を消す処理は無い（2026-10-02 確認）。Cloudflare 側（ダッシュボードの操作・
  別の自動化・アカウントの設定）を User が確認する必要がある。
- 戻し方: `develop` へ push（関門が通ったあと `Pro Review Pages` が同じ run で Worker を deploy し直す）か、Actions から手動実行。

## 目的

無料版の`develop` Reviewとは別に、PRO制限解除後の挙動を確認する。productionの店舗・D1・
Durable Objectsへ一切書き込まず、Cloudflare Free枠内のテスト環境として運用する。

## リソース境界

| 対象 | Pro Review | production/develop |
|---|---|---|
| Pages project | `inventory-app-pro-review` | `inventory-app` |
| Pages branch alias | `pro-review.inventory-app-pro-review.pages.dev` | `develop.inventory-app-c40.pages.dev` |
| Worker | `inventory-sync-pro-review` | `inventory-sync` |
| D1 | `inventory-store-pro-review` | `inventory-store` |
| Durable Objects | Pro Review Worker固有namespace | production Worker固有namespace |
| 新規店舗plan | `pro` | `free` |

Pro Review buildは`VITE_DEPLOYMENT_CHANNEL=pro-review`と`VITE_REVIEW_PLAN=pro`の完全一致時だけ
クライアント制限を解除する。URL parameterとlocalStorageでは解除できない。画面上部へ
`PRO REVIEW · テストデータ`を常時表示する。

## Access

Pagesへはproduction deployを作らず、`pro-review` branchのPreviewだけを配信する。Cloudflare Dashboardの
`Workers & Pages > inventory-app-pro-review > Settings > General > Enable access policy`を有効化する。
共有前に未認証ブラウザがCloudflare Access loginへ遷移することを確認する。

PagesのPreview Accessはproject内の全Previewを保護するが、production `*.pages.dev`は保護しない。
このためproduction branchへはdeployしない。Previewは既定で`X-Robots-Tag: noindex`が付く。

## 更新（通常はこちら）

`develop` へ push し、関門（`Develop Pages Preview`）が通ると **`Pro Review Pages`** が自動で走り、Pro Reviewもdevelopに追随する。
通常はこれだけでよく、Actionsを開く必要はない（D-077）。

- 出すのは関門を通った commit（`workflow_run` の `head_sha`）。関門のテストと同じものはここで繰り返さない
- 関門が落ちた commit は Pro Review にも出ない。本番 Worker に経路が無くて関門が止まった回は、
  Production Backend の apply が `Pro Review Pages` も起動する（apply から起こした関門の run では `workflow_run` が起きないため）
- apply を待たずに出したいときは手動実行する（手動の回はテストも回す）

`develop`以外の内容を入れたいときだけ`workflow_dispatch`を使う。
**実行時に選んだブランチをbuildする**ので、入れたいブランチを選ぶ。
default branch を `develop` に切り替えた（D-045）あとは、`workflow_dispatch` も Actions のUIから使える。
（切り替える前は workflow が default branch の `main` に無く、UI・APIとも使えなかった。
Claude Codeのセッションからは`403 Resource not accessible by integration`になる。push トリガはこれを迂回するために足した。）

1 回の run で **Worker → Pages の順に両方**を更新する。Pages だけ新しい状態にすると、
config 中継の新フィールドがゲスト側から落ちるなどの不整合が出るため、分離して実行しない。

D1 マイグレーションも同じ run で当てる。`scripts/migrate.sh` をセンチネル方式で回し、
**未適用のものだけ**を `inventory-store-pro-review` へ適用する（冪等・既存は触らない）。
**対象は Pro Review の D1 だけで、本番 D1 には一切触れない**（D-018 の分離）。
人手で当て忘れると、新しい Worker が存在しない table を参照して Pro Review だけ壊れるため、
検証環境はここで自動的に揃える。**本番は `Production Backend` の手動ボタン**（preflight → apply・User が押す → [CI/CD](../ci-cd.md)）
だけで適用し、この workflow からは適用しない。

`scripts/migrate.sh` は `DB_NAME` で対象を差し替える（既定は本番）:
`DB_NAME=inventory-store-pro-review ./scripts/migrate.sh`

push トリガも使えない状況（`develop`以外を入れる／workflowが落ちる）では、次の手動更新を使う。

## 初期構築・手動更新

1. `DB_NAME=inventory-store-pro-review ./scripts/migrate.sh` で未適用の migration だけを順に当てる（今は 0053 まで）。
2. `cd worker && npx wrangler deploy --env pro_review` で専用 Worker だけを更新する（`worker/` に入れた Wrangler 4 を使う）。
3. 次の3変数を設定してAppをbuildする。
   - `VITE_SYNC_WORKER_URL=wss://inventory-sync-pro-review.yuya-takaki.workers.dev`
   - `VITE_DEPLOYMENT_CHANNEL=pro-review`
   - `VITE_REVIEW_PLAN=pro`
4. `cd worker && npx wrangler pages deploy ../app/dist --project-name=inventory-app-pro-review --branch=pro-review` で
   Preview へ配信する（production branch へは出さない。Access が production を守らないため）。
5. Access、`noindex`、Worker URL、登録応答 `plan=pro`、本番 D1 を変えていないことを確認する。

2026-08-22〜23 の復旧では、Time Travel の bookmark を取ってから実 schema に合わせて migration を基準登録し、
残りを適用した（店舗1件・session/history 0件は前後で不変）。同じことが要るときは、先に bookmark を取る。

## Free枠と制限

- Pages Free: 月500 build、同時build 1、最大100 project。
- Zero Trust Free: 50 userまで。
- D1 Free: account合計5GB、1日500万row read・10万row write。
- SQLite Durable Objects Free: 1日10万request等の無料上限内。

無料上限を超えると追加課金ではなく、その種類の処理が翌リセットまで失敗する。Pro Reviewは少数の
テスト店舗・短時間の実機確認に限定し、負荷試験には使用しない。

## 意図的に無効な機能

Pro Review WorkerにはproductionのVAPID secretとcronを継承しない。Push通知の送受信確認はproduction用の
審査テスト店舗で別途行い、Pro Reviewから実利用者へ通知しない。

## 公式資料

- [Pages limits](https://developers.cloudflare.com/pages/platform/limits/)
- [Pages preview deployments and Access](https://developers.cloudflare.com/pages/configuration/preview-deployments/)
- [Cloudflare Zero Trust plans](https://www.cloudflare.com/plans/zero-trust-services/)
- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
