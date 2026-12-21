---
summary: Web Free 版の公開判定（WEB-01〜10）
status: 現行
covers:
  - worker/migrations
  - .github/workflows/production-backend.yml
reviewed: 2026-12-21
---

# Web Free版 公開準備チェックリスト

- 状態: 正式公開（Web Free版）の gate の正本。**今は後回し**（D-027: 機能の不足と実使用の不具合を先に直す）
- **すでに実際に使っている**: develop の画面（`develop.inventory-app-c40.pages.dev`）と本番 Worker・D1 を本番として扱っている（D-069）。
  このgateは「誰でも登録して使える正式公開」の判定で、今の実利用を止めるものではない。新規登録は止めてある（D-056）
- 照合: 2026-12-10 / `develop@c90337e6`（App 0.284.21・migration 0053。本番 Worker は 2026-12-08 apply の `a3aa5ad0`）。初回監査は `develop@bc9fb85`

## 公開scope

今回公開するのは、棚卸効率化を中心とするWeb/PWAのFree版です。

- account登録、店舗コード+PIN login、品目準備、棚卸、同期、履歴詳細、CSV書出し、account削除を提供する。
- 主経路は「品目を準備→棚卸を開始→中断/再開→完了→別端末で履歴確認→書出し」とする。
- 品目写真は端末側で圧縮してprivate R2へ保存し、推測困難な画像IDを含むURLでApp内表示する。共有結果には写真を含めない。
- 入出庫・発注確認は正式な在庫管理・発注送信として約束しない。搭載する場合はβ表示し、主要導線から分離する。
- 現行Appどおり固定Free上限を設けず、公開文面・画面・Workerと一致させる。
- 14日無料体験、Stripe、Pro販売、自動課金は提供しない。
- PostHogはrelease buildで無効とし、送信がないことを確認する。
- TWA、Google Play Console、store listing、Play Data Safetyは今回の判定対象外。

後続の提供順は [D-021](decisions/D-021.md) を参照します。

## Release candidate product contract

以下はURL・deploy条件とは独立した製品受入条件です。Claude Codeが実装し、Codexが差分と証拠を
独立reviewします。

- [ ] 品目取込は取込前に追加・更新・除外・errorを確認でき、通常操作で既存品目を黙って削除しない
- [ ] 全置換・上限超過・不正行・同日履歴衝突は、処理前に影響と選択肢を表示する
- [ ] 棚卸完了はsession・明細・snapshotの部分成功を残さず、再試行しても重複しない
- [ ] 同一店舗の別browser/端末から履歴一覧と明細を取得でき、同日複数回を上書きしない
- [ ] 過去棚卸取込はpreview、server保存確認、batch単位の取消、calendar/detail整合を持つ
- [ ] 入出庫は任意β、出庫は主要導線外、発注確認は「確認・記録（β）」で送信しないことが分かる
- [ ] β機能を利用しなくても、棚卸の主経路とaccount削除が完結する

## 現在のblocker

| ID | Gate | 現状 / 完了条件 | Owner |
|---|---|---|---|
| WEB-01 | canonical URL・contact | 実際に200で配信するhostと正式問い合わせ先を決定し、legal・削除URL・supportを同期 | User |
| WEB-02 | production origin / CORS | 許可Originは `inventory-app.pages.dev`・`inventory-app-c40.pages.dev`・`develop.inventory-app-c40.pages.dev`（`worker/wrangler.toml`）。許可/拒否は `Worker Health Check` が6時間ごとに実probeする。canonical確定後、その最終Originで再確認して完了 | Codex / User |
| WEB-03 | Pages production / routing | 今の本番の画面は Pages の `develop` branch（D-069）。Pages の production branch は旧build のまま。legal 3 route の308 loopは repository で解消（2026-10-05・`app/public/_redirects`）、公開URLでの再probeは未。Wrangler 4 に固定（CF-002）。canonical を決めたら production branch・resource名を固定 | Codex / User |
| WEB-04 | D1 migration | **経路はできた**: `Production Backend` の preflight（読むだけ）→ apply（migration を番号順 → 同じ run で Worker deploy → 同じ commit の画面）。2026-12-08 に 0053 まで、2026-12-15 以降の apply で 0054 まで適用（最後は 2026-12-19 の `a0617247`）。残りは release 時点の preflight 記録だけ | User |
| WEB-05 | 登録濫用 | `/store/create` は廃止。`/auth/register` は IP ごとの失敗で止める。今は登録そのものを閉じている（`REGISTRATION_CLOSED="1"`・D-056）。開くときに bot 対策を決める | Codex / User |
| WEB-06 | plan境界 | 現行Appどおり2台・150品目・履歴3回の固定上限を無効とし、規約・公開画面・通常App・Workerが同じ説明になることを確認。将来再導入するときはserver enforcementを別タスクで実装 | User / Codex |
| WEB-07 | 取込・履歴・data integrity | DATA-001/002・IMPORT-001の実装とCodex独立reviewは完了。release candidateで実D1・別browser・取込主経路を確認して通過判定する | Codex |
| WEB-08 | observability | 画面のエラーを D1 に集める仕組みはある（OPS-001・D-057・`scripts/errors.sh`）。死活は `Worker Health Check`。通知先・閲覧担当・障害確認手順が未定（[非機能要件](../non-functional.md)） | User / Codex |
| WEB-09 | critical E2E | 関門の E2E（`tests/core`・`tests/smoke.spec.js`）はローカル Worker で毎 push 回る。登録→品目取込→棚卸→同期/再接続→完了→別browser履歴詳細→CSV→削除を1本で、本番相当環境で回すものは未 | Codex |
| WEB-10 | production smoke / rollback | 公開URLで主経路・β境界・API・CORS・PWA・legal・削除を確認し、直前版へ戻す手順を検証 | User / Codex |

`https://inventory-app.pages.dev/` は2026-08-04のread-only確認で正常な公開先として利用できませんでした。
2026-08-29には現行repository設定に対応する固定・preview OriginのCORS応答を確認しましたが、
現在のrelease candidate SHAとproduction URLの証拠ではありません。URLを推測で本番正本にせず、
WEB-01〜03で対象resourceとSHAを固定して再probeします。

## 実装済み・再確認対象

- [x] CORSの現行repository実装はfail-closedで、許可/拒否の回帰testがある
- [x] sourceにはCSP、静的privacy/terms/support、rewrite、PWA denylistがある
- [ ] Cloudflare Pages上で`/privacy`、`/terms`、`/support`がredirect loopせず、最終200本文とCSPを返す
- [x] account削除のWorker/D1/DO/client処理とBack/a11y回帰testがある
- [x] 品目写真の認証付き登録・削除、画像形式/size検証、private R2 binding、account削除時purgeの回帰testがある
- [x] `migrate.sh`は0001〜0054を列挙し、列挙testがある（production適用状態はrelease前preflightで確定する）
- [x] production dependency auditは直近記録で0件。spreadsheet parserに隔離・上限・timeout testがある
- [x] develop の関門（E2E core＋smoke・Worker/App の芯のtest・経路の突き合わせ）が通ったときだけ画面を出す（[CI/CD](../ci-cd.md)）
- [x] 2026-10-02にWorker Version `29f6cb30-9dd2-49b7-8eab-34b4c6892ee9`をproductionへdeployし、health 200、許可OriginのCORS header、未知Origin 403、存在しない画像ID 404を実probeした
- [ ] 品目取込のpreview・非破壊default・明示的な全置換・error明細をrelease candidateで確認
- [ ] 棚卸完了後、同一店舗の別browserで一覧と明細が一致することを確認
- [ ] 入出庫・発注確認のβ表示、主要導線からの分離、発注非送信の文言を確認
- [ ] release candidateのclean checkoutでWorker test、App test、App production buildを再実行
- [ ] release artifactでPostHog・Stripeへの通信がないことをnetwork確認
- [ ] account削除を375px相当とkeyboardで実機確認

上の`[x]`はコードまたはpreviewまでの準備を示し、本番公開済みを意味しません。

## 公開手順

すべてUserの明示承認下で実行し、各段階の証拠をこの文書または [WEB-001](tasks/WEB-001.md) に残します。

1. release対象commit、resource名、canonical/contact、環境変数を固定する。
2. clean checkoutでWorker/App test、App build、production dependency auditを実行する。
3. `Production Backend` を `step=preflight` で回し、本番D1の適用状態を読む。D1 Time Travel（7日）の範囲内であることを確かめる。
4. `step=apply`（`confirm=APPLY-PRODUCTION`）で未適用の migration を番号順に当て、同じ run で Worker を deploy する
   （`scripts/migrate.sh` は sentinel 方式で未適用ぶんだけを当てる。途中まで適用済みでも二重にならない）。
   migration と Worker が同じ run で続くので、旧 Worker が新しい schema のまま動く窓は短い。
   それでも窓のあいだは取込・棚卸完了を避ける（台帳・claim の無いデータが増えるため）。

   0015・0016 より前のデータには台帳・claim が無い。fail-closed にしてあり、推測で fingerprint を作らない:

   | 対象 | 再送したとき | 対応 |
   |---|---|---|
   | 0015 前の取込バッチ | `409 legacy_import_unverified` | `DELETE /imports/:batchId` で取り消してから入れ直す |
   | 0016 前に完了した session | `409 completion_intent_conflict`（`reason: already_completed`） | 保存済みデータは無傷。修復は不要 |

5. health、認証、許可Origin、拒否Originをprobeする（`scripts/health-check.sh`）。
6. Pagesを明示したproduction branchへdeployする（今は develop branch が本番の画面 → WEB-03）。
7. 公開URLで新規登録、品目取込、棚卸、同期、別browser履歴詳細、CSV、β境界、legal、削除、PWAをsmokeする。
8. observabilityで当該requestを確認し、Userがrelease candidateを承認する。

途中で失敗した場合は次段階へ進みません。migrationは不可逆変更として扱い、
frontend/Workerのrollbackとdata recoveryを分けて記録します。

## 公開判定

- [ ] `WEB-01`〜`WEB-10`がすべて完了
- [ ] task board上のWeb P0が0件
- [ ] 未完のWeb P1にrelease影響、owner、期限、回避策がある
- [ ] test/build/auditの対象commitとcommandが記録済み
- [ ] [quality-scorecard.md](quality-scorecard.md)をCodexとClaude Codeが独立採点し、低い方でも基準を満たす
- [ ] production URLでUserが主要導線を確認
- [ ] Userがdeployと公開継続を明示承認

## 今回の対象外

- 14日Pro無料体験、trial entitlement
- Stripe Checkout / Customer Portal / webhook
- Pro契約の解約、支払失敗、猶予、返金
- TWA、Digital Asset Links、署名、target API
- Play Console、Data Safety提出、reviewer credentials、store画像
- PostHogの本番有効化
- 仕入先への発注送信、自動発注、入出庫・発注β機能の精度保証

対象外機能を先にlegal文面で「提供中」としません。

## Cloudflare公式資料

- [Pagesの静的HTML配信とextensionless redirect](https://developers.cloudflare.com/pages/configuration/serving-pages/)
- [Wrangler Pages設定と`--branch`の推論](https://developers.cloudflare.com/pages/functions/wrangler-configuration/)
- [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/)

本repositoryはD1の標準migration履歴tableではなくschema sentinel方式を使うため、
公式の一般手順をそのまま実行せず、`scripts/migrate.sh`と実schemaを照合します。
