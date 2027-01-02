---
summary: Worker の HTTP・WebSocket の経路と認可の一覧
status: 現行
covers:
  - worker/src/index.ts
  - worker/src/storeDataRoutes.ts
  - worker/src/storeStaffRoutes.ts
  - worker/src/storeSessionRoutes.ts
  - worker/src/storeTaskRoutes.ts
  - worker/src/routeTable.ts
  - worker/src/routeGuards.ts
  - worker/src/authHandler.ts
  - worker/src/storeHandler.ts
  - worker/src/staffHandler.ts
  - worker/src/staffAction.ts
  - worker/src/mcpRoutes.ts
  - worker/src/storeAiKeyRoutes.ts
reviewed: 2027-01-02
---

# API設計書 — 飲食店棚卸システム

| 項目 | 内容 |
|---|---|
| **Status** | 現行W1 API baseline（known gapを併記） |
| **Role** | Web Free版で実装済みのHTTP/WebSocket境界を一覧化する派生仕様 |
| **Source of truth** | [`worker/src/index.ts`](../worker/src/index.ts)（経路の表。店の経路は [`storeDataRoutes.ts`](../worker/src/storeDataRoutes.ts)・[`storeStaffRoutes.ts`](../worker/src/storeStaffRoutes.ts)・[`storeSessionRoutes.ts`](../worker/src/storeSessionRoutes.ts)・[`storeTaskRoutes.ts`](../worker/src/storeTaskRoutes.ts)）・[`routeTable.ts`](../worker/src/routeTable.ts)（振り分け）・[`routeGuards.ts`](../worker/src/routeGuards.ts)（操作者・権限）、[`authHandler.ts`](../worker/src/authHandler.ts)、[`storeHandler.ts`](../worker/src/storeHandler.ts)、[`imageHandler.ts`](../worker/src/imageHandler.ts)、[`accountDeletion.ts`](../worker/src/accountDeletion.ts)、[migrations](../worker/migrations/) |
| **Last verified** | 2026-12-10 / `develop@6e05815d`（経路は `worker/src/index.js` から機械で突き合わせた。下の旧記述は2026-11-02 / `develop@be58194`）。以前の記述:（migration 0034まで。「スタッフ・権限」「日誌・申し送り・通知」の節を追加。既存の表は2026-10-02 / migration 0018時点の記述のまま → DOC-004。production適用状態はrelease前preflightが正） |

実装と矛盾する場合は上記code/migrationを優先します。account削除の詳細は
[account deletion contract](quality-foundation/account-deletion-contract.md)、公開可否は
[Web公開準備](quality-foundation/web-release-readiness.md)を正とします。

## 現行W1 API baseline

### 共通境界

- JSON APIの成功はdataまたは`{ ok: true }`、失敗は主に`{ error, code? }`とHTTP statusで返す。
- repositoryのCORSはOriginをallowlist照合し、許可外を403でfail-closedにする。ただし実Pages hostとの
  設定不一致と旧production Workerは[WEB-001](quality-foundation/tasks/WEB-001.md)で未解消。
- Bearerは`Authorization: Bearer <token>`。token有効期間は30日（`TOKEN_EXPIRY_MS`）で、削除中/削除済みstoreは無効。
- トークンの入れ替え（SEC-006・D-058）: 要求に`X-Token-Rotate: 1`を付けると、発行から24時間（`TOKEN_ROTATE_MS`）を過ぎたトークンは2xxの応答で`X-Auth-Token`（新しいトークン・30日）に替わる（CORSで見せる。WebSocketは対象外）。古いトークンは5分だけ通る。5分を過ぎて古いトークンが来たら盗まれた疑いとして、そのトークンから続く一式（`family`）を消して401。ログアウトも一式を消す。期限切れはCronで毎日消す。
- 経路が無いときは404 `{ code: 'no_route' }`。この表の経路・メソッド・認可（Bearer・鍵を見るか）は `apiDoc.sqlite.test.js` が実の Worker と照らす（SDD-02）。行を足すときは最初の欄に `` `METHOD /path` ``、最後の欄に Auth を書く
- 本文の大きさ（SEC-05・`bodyLimit.ts`）: 認証・D1・DO より前の入口で、経路の形で決めた上限を超える本文を413 `payload_too_large`で断る（Content-Length が超えれば読まない。無い・偽る本文は読んだ量で断る）。ログイン・スタッフ・`/errors`・通知・在席・名前の経路は16KB（`MAX_SMALL_BODY_BYTES`）、設定は3MB（`MAX_CONFIG_TOTAL_BYTES`）に64KB（`BODY_SLACK_BYTES`）を足した大きさ、写真は1MB、ほかは1MB（`MAX_PAYLOAD_BYTES`）に64KB（`BODY_SLACK_BYTES`）を足した大きさ。経路の側の上限（各ハンドラの413）はこれまでどおり
- 「soft auth」はPIN設定storeで同店舗Bearer必須、PIN未設定legacy storeだけcodeで許可する。
- `POST /errors`（認証なし・あれば店を残す）: `{ errors: [{ kind, message, stack?, path?, version? }] }`（10件・16KBまで）→ `{ ok, recorded }`。IPごとに15分30回（429）。伏せて`client_errors`に1日1行でまとめる（OBS-001・D-057）。
- `GET /ops/errors?days=7`（運用だけ・鍵 `X-Ops-Key` = Worker の secret `OPS_READ_KEY`）: `{ days, rows: [{ fingerprint, source, kind, n, shops, first, last, version, message, path, stack }] }`（回数の多い順に50件・1〜30日）。店舗コード・端末の情報は返さない。鍵が無い環境は404、違えば401、IPごとに15分10回間違えると429（HARN-001・`opsErrors.ts`）。
- すべての応答に`X-Server-Time`（サーバーの時刻・ミリ秒。CORSで見せる）。端末はこれで時計のずれを直す。端末から来た時刻は1分より先の未来なら今に丸める（CLOCK-001・D-055）。

### 認証・account

| Method / path | 現行contract | Auth |
|---|---|---|
| `POST /errors` | 画面のエラーの報告（上の「共通境界」） | 不要。IPごとに15分30回 |
| `GET /ops/errors?days=7` | 運用のエラーの一覧（上の「共通境界」） | 鍵 `X-Ops-Key`（Worker の secret `OPS_READ_KEY`） |
| `GET /auth/register` | → `{ open }`。新規登録を受け付けているか（D-056） | 不要 |
| `POST /auth/register` | `{ storeName?, pin }` → `{ shopCode, token, storeName, plan, isPro, inTrial:false, trialEndsAt:null }`。暗証番号は6桁（同じ数字だけ・連番・くり返しは400 `invalid_pin`・D-036）、PBKDF2で保存 | 不要。IPごとに1時間5回（成否を問わず計上・超過は429 `rate_limited`）。bot対策は未実装。`REGISTRATION_CLOSED="1"` の間は403 `registration_closed`（D-056・2026-12-04から停止中） |
| `POST /auth/login` | `{ shopCode, pin }` → 同上entitlement付きtoken＋`pinUpgrade`（4桁の店だけ `{ due, overdue }`・6桁なら null）。4桁でも入れる。4桁で初めて入ったとき`stores.pin_upgrade_due`に30日後を入れる（migration 0037）。成功時は同storeの既存tokenを全失効 | 不要。store/IP単位の失敗制限あり |
| `POST /auth/pin` | `{ currentPin, newPin }` → `{ ok, pinUpgrade:null }`。オーナーが暗証番号を変える（D-036）。新しい番号は6桁・弱い並びは400。今の番号の間違いは401 `wrong_pin`でログイン失敗と同じ回数に数える（15分5回で429）。オーナーのtokenだけ（スタッフは403）。他のtokenは切らない | Bearer（オーナー）。IP単位の失敗制限あり |
| `POST /auth/logout` | 対象Bearerがあれば削除し`{ ok:true }`。tokenなしでも同じ応答 | 任意 |
| `DELETE /auth/account` | `{ requestId, pin, confirmation }`。UUID、現在PIN、認証store codeのcase-sensitive完全一致を要求。スタッフのtokenは403 `owner_only`（D-031） | オーナーのBearer + 再認証 |
| ~~`POST /store/create`~~ | **2026-10-08廃止**（404）。PINなしlegacy storeを認証なしで作れた旧経路。店舗は`/auth/register`でだけ作る | — |
| `GET /store/:code` | `{ shopCode, activeRoom, createdAt, plan, isPro, inTrial:false, trialEndsAt:null }` | 不要 |
| `POST /auth/staff-login` | スタッフが本人のPINでログインし、`auth_tokens.staff_id`付きのtokenを受け取る（migration 0022） | 不要。IP単位の失敗制限（`login`と共用）・スタッフ単位の失敗制限（`staff_login_attempts`） |
| `GET /auth/me` | tokenの本人（オーナー／スタッフ、役割、権限） | Bearer |
| `GET /staff/invite?token=` ／ `GET /staff/pending?key=` | 招待の中身／参加申請の状態。不在は404で、IPの失敗として数える | 不要。IP単位の失敗制限 |
| `POST /staff/join` | 招待URLから参加申請。申請は管理者の承認待ちになり、管理者へPush（やること`kind`も自動で作る・0028） | 不要。IP単位の失敗制限 |

`DELETE /auth/account`は棚卸/発注の2 Durable Objectsと店舗prefixのR2品目写真をpurgeし、D1の
inventory/session/history/order/movement/config/Push/token等を削除します。store rowは匿名tombstone、
requestIdだけのreceiptは7日（`ACCOUNT_DELETION_RETENTION_MS`）保持します。DOまたはD1失敗は成功扱いにせず503を返し、同じrequestIdで
再試行します。200/replay成功後だけAppがlocal業務data、端末ID/名、天気位置/cache、Push、authを消します。
本番の D1 は `production-backend.yml` の apply で適用する（2026-12-08 に migration 0053 まで）。

### Store data

| Method / path | 主なbody / response | Auth |
|---|---|---|
| `GET/PUT /store/:code/config` | 品目・辞書・価格等の設定JSON。保存後の塊（品目ごとの行へ分けた店では表を除いた残り）は1.5 MB（`MAX_CONFIG_BYTES`）、本文と組み立てた設定全体は3 MB（`MAX_CONFIG_TOTAL_BYTES`）まで。超えると413 `config_too_large`（`bytes`・`limit`。CAP-001）。品目ごとの表と`items`は`store_config_items`に品目ごとの行で置くことがある（`CONFIG_SPLIT`・D-059）。GETは今と同じ形に組み立てて返し、行へ分けた店では`_split: true`を付ける。品目の ID の表 `itemIds`（名前 → ID）は前の値に重ねて保存し、送らない古い端末の保存でも消さない（ITEM-001）。品目ごとのまとまり `items`（ID → 名前・単位・単価…）も持つ（移行中は表が正で、端末が保存のたびに作り直す・ITEM-001 I-4b）。金額を見られない人への応答と、その人の保存では `items` ごと落とす。GETは版`_version`を付ける（migration 0041）。PUT（丸ごと・古い端末）も版を進める | soft |
| `GET /store/:code/changes` | 変更の記録（`change_log`・追記だけ）。業務・品目と設定・チェック表・スタッフの「誰が・いつ・何を・前→後」。保存の道（tasks・mark・config・config/patch・checklists・staff の操作、棚卸・発注の完了と再開・入出庫・チェック表の✓＝REC-001 段2、AI の許可の変更）がサーバーの時刻で書く。スタッフと AI の許可（`ai_key`）の記録は管理者だけに返す。`marks=0` でチェック1つごとの記録（`mark`）を除く。書けなくても保存は止めない（AUDIT-001・D-054） | soft |
| `POST /store/:code/config/patch` | 変えたところだけ（`{ _patch: { keys, maps, lists }, _base }`・`shared/configPatch.ts`）。今の設定に重ね、版を進める（読んだ版のままのときだけ書く）。`_base`が前の版でなければ重ねた`config`を返す。権限・金額の規則はPUTと同じ（SYNC-1b・D-053）。上限はPUTと同じ（413 `config_too_large`） | soft |
| `GET/PUT /store/:code/inventory` | 進行中在庫JSON。PUTは1 MB（UTF-8 byte）guard。読んだ版のままのときだけ書き、重なれば重ね直す（4回でだめなら409 `inventory_busy`・CLOCK-001） | soft |
| `POST /store/:code/images` | `multipart/form-data`の`thumb`（64 KiB以下）と`full`（700 KiB以下）をJPEG/WebPとして検証し、非公開R2へ保存して128-bit乱数の`id`を返す | strict同store Bearer |
| `DELETE /store/:code/images/:id` | 同店舗prefixのthumb/fullをR2から削除。`id`は32桁hexのみ | strict同store Bearer |
| `GET/POST /store/:code/history` | GETは新しい順50件で各行に`serverRevision` / `serverSavedAt`を含む。POSTは`{ok,sessionId,date,serverRevision,serverSavedAt}`。sessionIdを持つ行は`(shop_code, session_id)`で一意、持たないlegacy行は日付で一意（migration 0012）。revisionは保存のたびに`shop_code`内の最大値+1（migration 0014） | soft |
| `DELETE /store/:code/history/:key` | `key`はsessionId（現行）または日付（legacy行）。日付指定では`session_id IS NULL`の行だけを消し、同日の別sessionを巻き込まない。sessionId指定では**対応する取込台帳の行も同じbatchで消す**（削除済み取込をreplayが「保存済み」と誤回答しないため）。`{ok,removed}`を返し、失敗は503 `history_delete_failed` | soft |
| `PUT /store/:code/room` | `{ roomCode }`でactive roomを更新 | soft |
| `GET/POST /store/:code/orders` | `sinceDays`は1〜1000日、default 400。header + lines | soft |
| `DELETE /store/:code/orders/:id` | header/linesを1 batchで削除。不在/他storeは404 `order_not_found`、rollbackは503 `order_delete_failed`（retryable） | soft |
| `GET/POST /store/:code/movements` | `{ id?,date?,type,note?,orderId?,savedAt?,lines[] }`。`type`は`in` / `out`必須（不正値は400 `invalid_type`）、`orderId`の形式不正も400。positive qty行をD1へ保存。GETはdefault 400日、最大1000件 | soft |
| `DELETE /store/:code/movements/:id` | header/linesを1 batchで削除。不在/他storeは404 `movement_not_found`、rollbackは503 `movement_delete_failed`（retryable）。**HTTP statusで返す**（旧実装は常に200） | soft |
| `GET/POST /store/:code/sessions` | 一覧または`type`が`stock` / `order`のbodyで作成。**不正な`type`はHTTP 400 `invalid_type`**（旧実装はrouterが200で包み直していた）。省略時のdefaultは`stock`。**進行中（破棄していない未完了）の`stock`があれば`stock`は作らず409 `active_exists`**（確認と作成を1文で行い、同時でも1つ・2027-01-01。`order`は止めない）。一覧・作成とも始めた人の`startedById`（スタッフID・オーナーは`owner`・2026-12-08。破棄できる人の判定に使う）を返す | strict同store Bearer |
| `PUT /store/:code/sessions/:uuid` | `active` / `incomplete`への更新だけ。**`completed`への遷移はこのAPIでは行わない**（409 `use_complete_endpoint`・書込み0件）。`completed`からの巻き戻しも409 `session_completed`。`completed`→`completed`は何も変えず冪等に200。不在/他storeは404 | strict同store Bearer |
| `DELETE /store/:code/sessions/:uuid` | 完了済みは409 `session_completed`で拒否。スタッフは`stock.discard`に加えて、管理者以外は自分が始めた（`started_by_id`）ものだけ。ほかは403 `discard_forbidden`（2026-12-08）。進行中だけを破棄し、`sessions.deleted_at`と`discarded_sessions`へ下書きを保存する。24時間以内は復元可能で、期限後は関連明細・履歴・取込台帳・完了claim・auditとともに完全削除。任意bodyの`draft`を復元用に保持する（migration 0018） | strict同store Bearer |
| `POST /store/:code/sessions/purge-unfinished` | 完了していない棚卸（作り直しも除く）を関連dataごと消す。全品目の削除と一緒に呼ぶ | strict同store Bearer + `item.purge` |
| `GET /store/:code/sessions/discarded` | 24時間以内に破棄したセッションを新しい順で返す。取得時に期限切れを関連dataごとpurgeする | strict同store Bearer |
| `POST /store/:code/sessions/:uuid/restore` | 破棄を取り消して中断中へ戻し、保存した下書きを返す。同じ種類の別の進行中sessionがあれば409 `active_exists`、期限切れは410 `discard_expired` | strict同store Bearer |
| `POST /store/:code/sessions/:uuid/complete` | **`sessions.type`で契約が分かれる**（下記「§3.1 棚卸完了API」）。`stock`は`{ inventory, prices, takenAt?, snapshot }` → `{ok,sessionId,type:'stock',date,itemCount,totalValue,snapshotSaved:true,serverRevision,serverSavedAt}`。`order`は`{ itemCount }` → `{ok,sessionId,type:'order',itemCount,snapshotSaved:false}`で`store_history`を書かない。**確定できるのは最初の1要求だけ**。同一intentの再送は保存済み結果（`replay:true`）、内容の違う再送は409 `completion_intent_conflict`。intentの同一性は**保存するcanonical snapshot全体**（`savedAt` / `activeMs`を除く）で判定する。棚卸日は`takenAt`ひとつで決まり、`snapshot.date`が違えば400 `snapshot_date_mismatch` | strict同store Bearer |
| `POST /store/:code/sessions/:uuid/reopen?by=&byId=` | 完了した棚卸を続きから再開（migration 0039・D-048）。棚卸だけ（発注・取込は409 `not_reopenable`）。最初の完了から3日以内（409 `reopen_expired`）・あとに別の棚卸を完了していない/記録がlocked（409 `reopen_locked`）・ほかに進行中が無い（409 `active_exists`）。オーナー・管理者か、完了した人（`completed_by_id`）だけ（403）。1 batchで、取り消す完了（時刻・人・件数・合計・指紋・snapshot）を`session_reopens`へ控え、`session_completions`を外し、`store_inventory`を記録の数で作り直し（数えた時刻は最初の完了の時点より後にしない）、`sessions`を`active`・`reopened_at`・`reopen_as_of`（最初の完了の時刻・何度再開しても同じ）にする。元の`inventory_lines`・`store_history`は完了し直すまで残す。再開中（`reopened_at`あり）は破棄・記録の削除・品目一括削除の掃除から除く。`GET /sessions`は`reopenedAt`・`reopenAsOf`・`reopenCount`を返す | 同store Bearer（オーナー・管理者・完了した人） |
| `GET /store/:code/sessions/:uuid/lines` | 完了済み棚卸の明細を`inventory_lines`から返す。明細・発注・入出庫・操作履歴の行は書くときに品目の ID（`item_id`・migration 0038・ITEM-001）も残す（読む側はまだ名前）。`session_id`と`shop_code`の両方で絞り、他store/不在はどちらも404。単価・在庫金額を含むためguestには出さない | strict同store Bearer |
| `GET/POST /store/:code/sessions/:uuid/audit` | migration 0017の`session_audit`へ操作履歴を追記・取得する。POSTはentry idで冪等、GETは同一店舗のsessionに限定。ルーム（RoomDO）も入力のたびに同じ表へ直接書く（REC-002。端末の送信はソロ用と予備）。中身の UPDATE は migration 0051 のトリガーで止める（`item_id` の後埋めだけ通る）。1文7行まで（13列・D1 の bound parameter 100 以内） | strict同store Bearer |
| `POST /store/:code/imports/:batchId/sessions` | 過去棚卸を1日ぶん取り込む。`{ date, items[], replaceSessionIds?[] }` → `{ok,sessionId,date,itemCount,totalValue,importBatchId,replaced,snapshotSaved,serverRevision,serverSavedAt}`。session / `inventory_lines` / `store_history` / 要求台帳を1つの`db.batch`で書く。sessionIdは`(shop_code,batchId,date)`から決まる決定的UUIDで、再送・並行要求でも1件へ収束する（migration 0014の一意index）。**まったく同じ要求の再送は、置換対象が削除済みでも同じ成功を返す**（`replay:true`）。同じ`batchId`+日付で内容が違えば409 `import_intent_conflict`（migration 0015の台帳）。上書きは文中の原子guardに全delete/insertを従属させ、1件でも条件を外れたら書込み0件（409 `replace_not_allowed`）。`replaceSessionIds`の上限は50件で、超過は書込み前に400 `invalid_replace`。**台帳を持たない既存取込（0015適用前・台帳削除後）は409 `legacy_import_unverified`**で、取消してからでないと上書きできない。snapshotはserverが検証済み行から生成する（clientの`snapshot`は保存しない）。**上書きした棚卸の操作ログ（`session_audit`）は消さず**、記録帳（`change_log`）に `session`/`replace` を残す（REC-003） | strict同store Bearer |
| `DELETE /store/:code/imports/:batchId` | 取込バッチ単位の取消。`{ok,removed,sessionIds[],importBatchId}`。`import_batch_id`が一致するsessionと明細・履歴・完了claim・**要求台帳の行**だけを消し、通常の棚卸（NULL）と別バッチには触れない。**対象取得のSELECTは削除と同じ`db.batch`の先頭**にあり、応答の`removed`/`sessionIds`は実際に消した対象と必ず一致する（旧実装はbatch外SELECTのため、直前に確定した取込を消しても`removed:0`を返しえた）。batchのどこで失敗しても503 `cancel_failed`（`retryable:true`）で全体rollback。2回目は`removed:0`で成功（冪等）。消したときだけ記録帳に `import`/`cancel` を残す（REC-003） | strict同store Bearer |
| `GET /store/:code/ledger?from=n` | 記録の封（REC-001・D-063）。端末が覚えた封から今の封までのつながりを返す | 同store Bearer（店の人なら誰でも） |
| `GET /store/:code/ledger/:n/rows` | その封に入った記録の行（端末で封と合うかを計算する） | 同store Bearer・管理者とオーナーだけ（403 `forbidden`） |
| `GET /store/:code/export?kind=tasks\|checklists\|changes&from=&to=&next=` | 記録をサーバーから期間で書き出す（RET-001・復元）。金額は `money` の無い人には落とす | 同store Bearer + `report` |
| `POST/DELETE /store/:code/push/subscribe` | 8 KiB以下のPushSubscription、または`{endpoint}` | strict同store Bearer |

### 3.1 棚卸完了API（`POST /store/:code/sessions/:id/complete`）

> 2026-08（DATA-002）に確定した契約。2026-12-10 の照合では節の中身までは再確認していない（再開 `reopen` は上の表）。

現状バラバラな「完了時の3処理」を1つのAPIに集約し、サーバー側で一括実行する。
途中失敗による不整合を防ぐ（トランザクション化）。

R2 は未導入のため、生スナップショットは D1 `store_history` へ同じ batch で書きます（現行の実装）。

**契約は `sessions.type` で分かれます**（DATA-002 第1修正セッション §1）。
種別を見ずに「snapshot 必須」を全経路へ課していたため、在庫入力を伴わない
発注セッションは完了できませんでした。

#### stock（棚卸）

```
POST /store/:code/sessions/:id/complete        （要認証・type=stock）

リクエスト:
{
  inventory: { "コーヒー豆": { qty: 5, unit: "kg" }, ... },
  prices:    { "コーヒー豆": 2000, ... },
  takenAt:   "2026-08-11",           // 省略時は当日。実在日でなければ 400
  snapshot:  { items[], ... }        // **必須**。無ければ 400 snapshot_required
                                     // date を入れる場合は takenAt と一致が必要
}

サーバー側の処理（1 db.batch = 1トランザクション）:
  1. INSERT INTO session_completions …（**claim**。status <> 'completed' が条件）
  2. UPDATE sessions … status='completed', ended_at, item_count, total_value
  3. DELETE + INSERT inventory_lines（複数行を1文へまとめる。持ち主は sessions への JOIN で確認）
  4. INSERT INTO store_history … SELECT … FROM sessions WHERE id=? AND shop_code=?
     （sessions を参照するので、直前にセッションが消えても snapshot だけが残らない）
  5. SELECT revision, updated_at FROM store_history …（**同じ batch 内**で読み戻す）

  2〜4 はすべて「自分の fingerprint の claim 行が存在すること」に従属します。

レスポンス:
{ ok: true, sessionId, type: 'stock', date, itemCount, totalValue,
  snapshotSaved: true, serverRevision, serverSavedAt }
```

- **棚卸日は `takenAt` ひとつで決まります**（DATA-002 再レビュー §2）。
  `snapshot.date` を送る場合は `takenAt` と一致していなければ **400 `snapshot_date_mismatch`**
  （書込み0件）。省略時は `takenAt` を使います。旧実装は両方を別々に受理していたため、
  `inventory_lines.taken_at = 08-09` と `store_history.snapshot_date = 08-10` という
  分裂した記録を保存できました。保存後は session / lines / history / snapshot JSON /
  一覧 / 詳細のすべてで同じ日付になります。
- **確定できるのは最初の1要求だけです**（DATA-002 再レビュー §3）。
  確定内容は `session_completions`（migration 0016）へ fingerprint として残ります。
  - まったく同じ intent の再送 → 保存済みの結果を返す（`replay: true`）
  - 数量・単価・日付・明細・件数・合計が違う再送 → **409 `completion_intent_conflict`**。
    既存の lines / snapshot / itemCount / totalValue / endedAt / revision は変更しません。
  - fingerprint は **server が検証・正規化した値だけ**から作ります。対象は
    「保存する canonical snapshot **そのもの**」から下の除外鍵を落としたもの＋種別・日付・件数・合計・明細行です。
    client が送る fingerprint は受け取りません。
    - **除外するのは `savedAt` と `activeMs` の2つだけ**。`savedAt` は server 時刻で毎回変わり、
      `activeMs` は同じ画面から再試行するたびに増えるため、含めると正当な再送が 409 になります。
    - それ以外（`items` の全列 = 数量・単位・単価・小計に加え `code` / `flagged` / `category` /
      `lotSize` / `prevMonth` / `tagA` / `tagB`、および `entryLog` / `auditLog` / `participants` /
      `flaggedItems` / `axisNames` / `locked`）は**すべて含めます**。
      保存対象なのに指紋から漏れていると、その項目だけを変えた再送が replay 成功になり、
      **サーバーは旧内容・端末は新内容**という食い違いを作ります。
  - 勝者判定に **timestamp を使いません**。claim の PRIMARY KEY と fingerprint が
    排他 token なので、同一ミリ秒に届いた2要求でも片方だけが確定し、混合状態になりません。
  - **0016 適用前に完了した session** は claim 行を持たないため、同じ内容の再送でも
    `409 completion_intent_conflict`（`reason: already_completed`）で fail-closed にします。
    保存済みデータは無傷で、詳細APIから内容を確認できます。
  - claim はあるのに `store_history` が消えている場合は `409 completion_record_missing`。
    `snapshotSaved: true` を返しません。

- **snapshot 必須**（第2セッション §1）。明細だけ書いて表示用 snapshot が無い状態が R-001 そのもので、
  完了要求に載せさせることで3テーブルを必ず同時に揃えます。
- **保存する snapshot は server が canonical 化します**（DATA-002 §1）。
  `sessionId` / `date` / `type` / `items` / `itemCount` / `totalValue` / `savedAt` は
  **client 値を採らず**、検証済みの `inventory` 行から組み立てます。
  client が偽った件数・合計・sessionId は履歴に残りません。
  - 数量・単位・単価・小計は明細行の値で**上書き**します（正規化）。
  - `qty` を持つ品目の集合が明細行と一致しない場合は保存せず **400 `snapshot_mismatch`**。
    多い＝サーバーに明細が無いものを「入力済み」と主張、少ない＝明細が履歴から欠ける。
    どちらも「一覧と詳細が食い違う」状態になります。
  - `qty: null`（棚卸で数えなかった品目）は表示のためそのまま残します。
  - 任意 metadata は allowlist のみ:
    `entryLog` / `auditLog`（各5,000件まで・`MAX_SNAPSHOT_LOG_ENTRIES`）、`participants`（50件まで）、`flaggedItems`、
    `activeMs`、`axisNames`、`locked`。それ以外の鍵（`dirty` / `synced` / `serverRevision` など）は捨てます。
- **inventory 0件の完了は 400 `empty_inventory`**。明細も items も無い「完了」は、
  一覧に出るのに詳細が空という R-001 そのものになるため、公開契約として拒否します。
- **孤児を作らない**: 事前の存在確認と batch の間にセッションが消える／他店舗のものになる競合でも、
  UPDATE が0行になり、`inventory_lines` と `store_history` も存在条件で0行になります。応答は404。
- **冪等**: 同じ `sessionId` へ同じ payload を再送しても、明細を貼り直し snapshot を上書きするだけです。
- **新旧判定**: `serverRevision` は `store_history` 保存のたびに `shop_code` 内の最大値+1 で採番されます。
  client の `updatedAt` / `savedAt`（端末時計）はサーバー側の判定に使いません。
- **revision は自分の write の値だけを返します**。読み戻しの SELECT を書き込みと同じ
  `db.batch()`（=1トランザクション）へ入れているため、batch の外で別要求が保存しても
  その revision が混ざりません。読み戻せない場合は `serverRevision: null` で成功させず、
  書込みごと巻き戻して 503 `complete_failed`（`retryable: true`）を返します。

#### order（発注確認）

```
POST /store/:code/sessions/:id/complete        （要認証・type=order）

リクエスト:
{ itemCount: 12 }                    // 発注行の件数。0〜500

レスポンス:
{ ok: true, sessionId, type: 'order', itemCount, snapshotSaved: false }
```

- **`store_history` も `inventory_lines` も書きません。** 発注の正本は `orders` / `order_lines`
  （`POST /store/:code/orders`）で、App の完了一覧も `type === 'order'` を除外しています。
  架空の marker snapshot を作ると、履歴・カレンダー・分析に発注が棚卸として現れます。
- `snapshot` または空でない `inventory` を送ると **400 `snapshot_not_allowed`**。
  「発注なのに棚卸の snapshot を作ってしまう」経路を API 側で塞ぎます。
- 一覧の `itemCount` は **client 値（検証済み）** を採ります。発注明細は別経路・別タイミングで
  冪等に書かれるため、完了を `order_lines` の到着に依存させると、未送信キューが残っている間だけ
  発注を完了できなくなります。detail の正本は `orders` 側です。
- 状態確定は単一 UPDATE（=原子的）。同じ要求の再送は冪等です。

#### 状態遷移（stock / order 共通）

`PUT /store/:code/sessions/:id` は **`active` / `incomplete` への更新だけ**を扱います。

- `completed` への遷移は **このAPIでは行いません**（409 `use_complete_endpoint`・書込み0件）。
  汎用PUTで completed にできると、`inventory_lines` も `store_history` も持たない
  completed session を作れてしまいます（＝一覧には出るのに詳細が空。R-001 そのもの）。
  完了は必ず `POST /sessions/:id/complete` を通します。
- 既に `completed` の session へ `completed` を送った場合は、**何も変更せず**冪等に 200。
- `completed` → `active` / `incomplete` は 409 `session_completed`。
  完了応答を取りこぼした端末は保留していた `touch()` をそのまま送ってくるため、
  旧実装はそれを適用して `status='active'` / `ended_at=NULL` / `item_count=<入力途中>` に
  巻き戻していました。`inventory_lines` と `store_history` は残るのに一覧だけ進行中へ戻るため、
  完了済みの詳細へ到達できなくなります。
- 不在・他店舗は 404（IDの実在を漏らしません）。

`DELETE /store/:code/sessions/:id` は session 行だけでなく、
`inventory_lines` / `store_history` / 取込台帳 / 完了 claim を**1 batch でまとめて**消します。
旧実装は session 行だけを消しており、孤児（F-004）と stale な台帳を残していました。

### スタッフ・権限（migration 0022〜0025・0027）

権限の名前とまとまりは `shared/permissions.ts`（AppとWorkerが同じファイルを読む）。
オーナー・管理者は全権限。スタッフは在庫管理・タスク管理・データの更新・レポート・他の人が登録した業務の編集（`taskEdit`・D-078）の5まとまりのオン・オフ。
PINのない古い店舗（tokenなし）はオーナーと同じに扱う。

| Method / path | 現行contract | Auth |
|---|---|---|
| `GET /store/:code/staff` | スタッフ一覧 | 管理者（`staffHandler._requireAdmin`） |
| `POST /store/:code/staff/invites` ／ `DELETE …/staff/invites/:inv_id` | 招待の作成（4 KiB以下・`{ name, groups[], admin }`。選んだ権限を参加した人が持つ・0040。古い端末の `{ name, role }` も受ける）／取り消し | 管理者 |
| `POST /store/:code/staff/:st_id/(approve\|reject\|stop\|resume\|delete\|role\|grants\|unlock)` | 承認・却下・停止・再開・削除・役割・権限・ロック解除 | 管理者 |
| `GET /store/:code/staff/names` | 担当に選べる人（オーナーを先頭に、承認済みのスタッフ） | 同store Bearer |
| `GET /store/:code/staff/:id/activity?days=30` | その人の作業時間とやったこと | 同store Bearer + `monitor` |
| `POST /store/:code/presence` | アプリを開いている知らせ（90秒ごと、閉じるときは`state:'off'`）。1 KiB以下 | 同store Bearer |
| `GET /store/:code/presence?days=7` | いま開いている人・開いていた記録 | 同store Bearer + `monitor` |
| `PUT /store/:code/owner-name` | オーナーの名前。過去の記録の名前もそろえる | オーナーだけ |
| `PUT /store/:code/store-name` | 店名 | オーナー・管理者 |

既存の経路にも権限がかかる: `POST /sessions`は`stock.start` / `order.start`、`POST/DELETE /images`は`item.edit`、
`POST /sessions/purge-unfinished`は`item.purge`（全品目の削除と一緒に呼ぶ）、`DELETE /history|orders|movements/:id`は`stock.discard`。
2026-11-02（D-032）から、`GET /history`は`report`か`count`、`POST /history`は`stock.finish`、`PUT /inventory`は`count`、
`POST /orders`は`order.draft`、`POST /movements`は`move`か`item.admin`。権限が無ければ403 `forbidden`（`missing`に不足の権限）。
金額（単価・小計・在庫金額）は`money`の無い人への`GET /config`・`GET /history`・`GET /sessions/:id/lines`で落とす。

### 日誌・通知（migration 0020・0021・0026〜0031・0033。申し送り 0032 は 2026-12-05 にやめた）

| Method / path | 現行contract | Auth |
|---|---|---|
| `GET /store/:code/tasks?sinceDays=` | やること一覧。`sinceDays` を省くと（端末の同期）、日付が古くても直近120日に消した・終えたものを含む。「管理者だけ」（`visibility='admins'`）は管理者にだけ返す | 同store Bearer |
| `POST /store/:code/tasks`（引き受け） | `claimTaskId`・`expectedAt`・`assignmentAction`（claim/release）。認証した本人の操作だけ。共有・未完了・誰でもを個人指定にし、本人の引き受けだけ解除可。競合は409、履歴と同時保存。GET の claimed で判定 | 同store Bearer |
| `POST /store/:code/tasks`（管理者の再割り振り） | `claimTaskId`・`expectedAt`・`assignmentAction`。force は管理者のみ、targetId は同店の別の有効な人。ack は本人のみ、noticeAt に GET の reassignment を指定。権限不足403・競合409。targetId が none なら担当を未定に戻し管理者の要確認へ残す（0066）。担当が未定の業務にも使える | 同store Bearer |
| `POST /store/:code/tasks`（再対応） | `claimTaskId`・`expectedAt`・`assignmentAction`。requestRework は他の人が完了した共有業務に理由 reason（必須・200字まで）を添える。withdrawRework は依頼者だけ、reopen は完了者だけ。GET は rework（mine/other/received/sent/pending または null）、当事者と管理者への reworkReason、reopenCount を返す。0066 で due（ISO・未来・任意。無ければ24時間）を追加し、GET は reworkDue・reworkLimit・reworkAnswer・reworkEscalated・reopenReason も返す。declineRework（完了者・reason 必須）、escalateRework（依頼者）、adminReopen（管理者・reason 必須）、settleRework（管理者・完了のまま終える）。期限を過ぎた依頼は cron が管理者へ1回知らせる | 同store Bearer |
| `POST /store/:code/tasks`（作業の流れ・0066） | `claimTaskId`・`expectedAt`・`assignmentAction`。start（担当）、stop（担当・start の取り消し。Worker が対応しているかは checklists の taskStop）、return（担当・reason 必須。登録者へ未定で返す。引き受けた業務は anyone へ）、close（登録者・管理者・reason 任意。done_at と closed_at を付ける）、revive（close の取り消し）、ackReopen（管理者に戻された本人の確認）。reason は100字まで。GET は startedAt・returnedBy・returnReason・closedAt・closeReason・planId。新規の業務は `planId`（同じ店の予定の id）を付けられる。競合409 | 同store Bearer |
| `GET /store/:code/tasks?personal=1` | 本人の個人用タスク・実施日のみ。`end` は終わる日、`periods:true` は 0071、`details:true` は 0072（`time`・`note`・`steps`・日ごとの✓ `ticks`）、`more:true` は 0073（`endTime` とリマインド）に対応した Worker の印。店舗と認証IDで限定し、private, no-store | 同store Bearer必須 |
| `GET/POST /store/:code/reminders` | 業務のリマインド（migration 0070）。共有の業務と、本人の自分のみの業務（0073 の Worker から）。GET は本人の `reminders`（taskId・at）。POST は taskId と at（UTC の ISO・これから400日以内。null で取り消し）。1業務に本人1件・200件まで。終えた・消した・見えない業務は409。時間が来たら本人の端末へ通知して行を消す（毎分の cron）。checklists の GET の `reminders:true` が対応の印 | 同store Bearer必須（本人の分だけ） |
| `GET /store/:code/tasks?groups=1` | 対象者・作成者・管理者。groups に進捗率 percent と本人状態 mine。`repeats:true`（0069 に対応した Worker の印）と `periods:true`（0071。期間のある業務は start も返す）、繰り返しの決まり rules・店の休業日 closed を付ける。繰り返しの今日の回は、行が無くても `決まりのid.日付` で入る。過ぎた回は `days`（初め31・最大400）日ぶん。管理者だけ members に対象IDと完了時刻。no-store | 同store Bearer必須 |
| `POST /store/:code/tasks`（全員完了） | groupTask 内の actor は認証IDと照合。add は task.create、text・day・ids（2〜100人）と任意の repeat（個人用と同じ形・migration 0069）・end（終わる日。1回だけなら day が始まり、end が期限・0071）・time・endTime・note・steps（個人用と同じ形・0073）。steps は本人の id・version・ids で、自分のサブタスクの✓を置き換える（済ませる前だけ）。end・members は繰り返しの終了と対象者の変更で、作った人と管理者のみ、version 必須。mark は本人の id（タスクID）・version・done、競合409。cancel は管理者のみ未完了タスクを取り下げ。replace は管理者のみ停止・退職した未実施者 from を有効な未選択者 to に交代 | 同store Bearer必須 |
| `GET /store/:code/tasks?notices=1` | 店のお知らせ。30日（`NOTICE_DAYS`）以内・50件まで。本人の read と canRemove を付ける。no-store | 同store Bearer必須 |
| `POST /store/:code/tasks`（お知らせ） | notice 内の actor は認証IDと照合。add は task.create、id・title（60字）・body（500字）。同じ id の送り直しは1件のまま。ほかの使っている人へ通知。read は本人の印（ids）。remove は出した人と管理者、行は残す | 同store Bearer必須 |
| `POST /store/:code/tasks`（個人用） | personalTask 内の actor は認証IDとの一致確認専用。op は add/edit/mark/steps/remove。追加以外は id・version 必須。text 200文字、day、repeat は once/daily/weekly/monthly、任意の end（終わる日。day 以降。送らなければ前のまま・0071）、任意の time（HH:MM）・endTime（time より後・0073）・note（500字）・steps（`{id,text}` を20個まで）（null か空で外す。送らなければ前のまま・0072）。mark は on と done。steps は on の日に済んだサブタスクを ids で置き換える（90日分まで残す）。競合409。共有の変更履歴には保存しない | 同store Bearer必須 |
| `POST /store/:code/tasks`（引き継ぎ） | 同じID・版と assignmentAction。担当本人が offer（targetId は同店の有効なスタッフまたは owner）・cancel、受け手が accept・decline、元担当が辞退を dismiss。承諾で担当交代。GET は本人に応じ handoff（none/sent/received/declined）を返し、handoffTo は依頼者のみ | 同store Bearer |
| `POST /store/:code/tasks` | やることの作成・更新（idで判定）。作った人・完了した人はserverが刻む。新規は`task.create`、「管理者だけ」は管理者だけ。更新は`taskWrite.ts`の規則で、古い更新は`stale:true`で捨てる。名前・日付・メモなどを直すのは作った人・オーナー・`task.editOthers` を持つ人（D-078）、消すのは作った人とオーナーだけ（`auto_` は直す・消す不可。管理者の端末の自動更新だけ通す・D-070）。**`changed`（変えた項目）付きの送信は今の行に重ね（`taskPatch.ts`）、順番はサーバーの時刻。返事に重ねた`task`、同じ項目を先に直されていれば`conflicts`、消されていれば`deleted:true`**（SYNC-1・D-053）。`changed`の無い古い端末は丸ごと（従来どおり）。済みを外す送信に`undoReason`（任意・200字まで）があれば、変更の記録の「取り消し」の行に`reason`として残す（業務の行には持たない・2026-12-07）。追加・担当の変更で該当端末へPush。`timeMode`（by＝までに・from＝から・null）と `notifyDone`（完了を登録した人へ通知・既定 false）。送らない古い端末の保存では前の値を残す（0063） | 同store Bearer（+ 新規は`task.create`） |
| `GET/POST /store/:code/tasks/:id/files` | 付けられる形は `shared/taskFiles.ts`（画像・PDF・文書と、音声の m4a・mp3・aac・wav。音声に対応した Worker かは checklists の audioFiles）。写真は付加情報（位置情報など）を除いて保存し、読めなければ 400。消した業務の添付は30日の後に定期処理が消す。添付一覧（`editable` は変えてよいか）。`of`＝`personal`・`group`・`routine` で、自分のみ・全員完了・定期の添付（なければ共有の業務）。file 指定でダウンロード。POST は multipart の file、削除は file と remove=1 をクエリに指定。5MB・10件まで | 同store Bearer。閲覧は持ち主の業務と同じ、追加・削除は編集権限がある場合のみ（`worker/src/fileOwner.ts`） |
| `GET/POST /store/:code/tasks/:id/notes` | 進行中のやることの経過（足していくだけ） | 同store Bearer。見える人なら誰でも |
| `GET/POST /store/:code/templates` | やることのお気に入り（ひな形・migration 0035）。読むのは店の誰でも、足すのは `task.create`、直す・外すのは作った人と管理者（403 `template_forbidden`） | 同store Bearer |
| `POST /store/:code/tasks/:id/mark` | 「全員」のやることに自分の済み印 | 同store Bearer |
| `GET/POST /store/:code/checklists` | ルーティン（チェック表）。GET は extendedTasks・taskOptions（0063 の項目に対応した Worker の印）・routineOptions（0064）・routineEnd（0067）・routinePlan（0068）・taskStop（開始の取り消し）と `closed`（店の休業日 `{ week, dates, updatedAt }`）、breaks は開始・終了日ペアの配列（100件まで）。monthly の repeatDays は従来値に加え単独の W[1〜5/L][曜日0〜6]・E1〜27・B0〜15。作るのは「やることを作る」を持つ人、直す・消すのは作った人と管理者（403 `checklist_forbidden`。`task.editOthers` を持つ人は直すだけ・D-078）。`endDate`（この日まで。空で取り消し）・`allowSkip`（false で担当者のスキップを止める）。送らなければ前のまま。順番はサーバーの時刻。`baseUpdatedAt`（前に見ていた版）を送ると、その間に他の人が直していたら上書きせず`{ stale, conflict, checklist }`（CLOCK-001）。`carryOver`（true で未実施を持ち越す。始めた日を carryFrom で返す。送らなければ前のまま）。`onlyDate`・`onceId` 付きは1日だけの変更で、元の定期のその日を休みにし、同じ日に1回だけの表を作る（同じ batch。✓のある日・休みの日は409）。`fromDate`・`nextId` 付きは「この日から」の変更で、元の定期を前の日で終わりにし、その日から新しい定期を始める（同じ batch。明日以降・始まる日より後だけ。返事は `checklist` と `next`）。`onClosed`（true で店の休業日にも出す。送らなければ前のまま） | 同store Bearer |
| `POST /store/:code/checklists/closed` | 店の休業日（migration 0068）。`week`＝`[この日から, 曜日 '0,3']` の配列、`dates`＝開始・終了日ペア（どちらも100件まで）、`baseUpdatedAt`。版が違えば書かずに `{ conflict, closed }`。変えるのは管理者（403 `checklist_forbidden`） | 同store Bearer |
| `POST /store/:code/checklists/:id/runs/:YYYY-MM-DD/mark` | その日の✓。担当の人がいれば担当と管理者。圏外で付けて後から届くときは `at`（押した時刻）を付ける: 1分より前なら印の時刻に使い、届いた時刻は変更の記録に残る（未来・その回の日より前は使わない）。先に付いた✓と、`at` より後に直された印は変えない。itemId が `*` なら回ごとのスキップ（state は skip・reason 必須。まだの項目だけ）とその取り消し（state なし） | 同store Bearer |
| `PUT /store/:code/push/prefs` ／ `POST /store/:code/push/test` | この端末が誰のものかを揃える（`{ endpoint, byId }`。道の名前は通知の設定があったころのまま。以前の端末が送る `prefs` は読まない）／試しの通知 | 同store Bearer |

movementのpersist正本はD1 migration 0010で、Appはlocal cacheへ即時保存後にPOSTし、ログイン直後・起動時・在庫タブ・仕入れ/カレンダー/履歴の画面表示時に
GET結果をid mergeします（起動時と在庫タブは2026-11-28追加）。WebSocketによるreal-time movement同期はありません。入出庫（movement）のclient recordの
`source` / `importBatchId`は現行API/schemaへ保存されません（**過去棚卸取込の`importBatchId`は
migration 0013 で `sessions.import_batch_id` として保存されます**。両者は別物）。
production D1の適用状態は固定値として断定せず、release前のread-only preflightで確認します。
適用順・rollback可否・切替境界は[Web公開準備](quality-foundation/web-release-readiness.md)の「公開手順」を正とします。

### AI の入口（MCP・migration 0054・試作）

AI（Claude など）から店を読み、業務・品目・入庫を足す（業務は直すことも）入口。設計は [MCP サーバー](mcp-server.md)。
ログインのトークンは通さず、店の管理者が発行した **AI 用の鍵**（`pak_…`）か、AI の「つなぐ」で管理者が「許可する」を押して渡した
**アクセストークン**（`pat_…`・OAuth 2.1）で入る。D1 にはどれもハッシュだけ。
鍵ごとに道具のまとまり（`read` は常に・`money`・`tasks.add`・`tasks.edit`・`items.add`・`stock.in`・`items.image`）を選び（OAuth でつなぐときは全部）、1分あたりの回数に上限（`aiKeys.ts` の `AI_KEY_CALLS_PER_MIN`）がある。

| Method / path | 現行contract | Auth |
|---|---|---|
| `GET /store/:code/ai-keys` | 鍵の一覧（`{ keys: [{ id, name, scopes, createdAt, createdBy, lastUsedAt, revokedAt }] }`。鍵そのもの・ハッシュは返さない） | 管理者（オーナーを含む） |
| `POST /store/:code/ai-keys` | 発行（16 KiB以下・`{ name, scopes[] }`）。応答の `key` はこのときだけ。生きている鍵は店に5つまで（`MAX_AI_KEYS_PER_STORE`）で、超えると409 | 管理者（オーナーを含む） |
| `POST /store/:code/ai-keys/:aik_id/revoke` | 取り消し（すぐ通らなくなる。行は記録の「誰が」のために残す） | 管理者（オーナーを含む） |
| `POST /store/:code/ai-keys/:aik_id/scopes` | 許可を変える（`{ scopes[] }`・read は常に入る）。手で作った鍵も OAuth でつないだ AI も同じ。入口は呼ばれるたびに許可を読むので、狭めると今のトークンにもすぐ効き、広げるのもつなぎ直しなしで効く。`{ ok, scopes, changed }`。並びでなければ400、外した接続は409。変えたときだけ記録帳に `ai_key`・`scopes`（変えた人と前後）を足す（管理者だけが読める） | 管理者（オーナーを含む） |
| `POST /mcp` | MCP（Streamable HTTP・状態なし）。JSON-RPC を1つ受けて JSON で1つ返す（通知は202）。方法は `initialize`・`ping`・`tools/list`・`tools/call`。鍵が無い・違う・取り消し済み・切れたトークンは401（`WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource"`）、回数の上限は429（`Retry-After`）、本文は256KB（`MAX_MCP_BODY_BYTES`）まで（超えたら413）。知らない `MCP-Protocol-Version` は400（受ける版は 2025-11-25・2025-06-18・2025-03-26）。`tools/list` は許可に関わらず全部の道具を返す（許可を広げたらつなぎ直さずに使える）。道具はあるが鍵の許可に無いときは呼んだときに403（`WWW-Authenticate: Bearer error="insufficient_scope", scope="…"`。管理者がメニューで許可を足せる）。誤りの `error.data.next` に AI が次にすることを入れる | AI 用の鍵 `Authorization: Bearer pak_…` か `pat_…`（ログインのトークンは401） |
| `GET /mcp` | 405（サーバーからの SSE は出さない） | 不要 |
| `GET /store/:code/ai-connect/:oar_id` | 「許可する」画面に出すもの（`{ clientName, redirectHost, scopes, trust, knownAs }`。`scopes` は許すことになる全部のまとまり。`clientName` は相手の名乗り、`trust` は戻り先で見分けた `known`（Claude・ChatGPT の公式）・`local`（手元のアプリ）・`unknown`）。切れた・使った依頼は404 | 管理者（オーナーを含む） |
| `POST /store/:code/ai-connect/:oar_id` | 許可する・断る（`{ allow }`）。許すのは全部のまとまり（`scopes` を送っても見ない・User 2026-12-15）。`{ redirect }`（AI の戻り先と code か `error=access_denied`）。同じアプリの前の許可は取り消す。つながりと鍵は合わせて店に5つまで | 管理者（オーナーを含む） |
| `GET /.well-known/oauth-protected-resource` | RFC 9728。`{ resource: <origin>/mcp, authorization_servers: [<origin>] }` | 不要 |
| `GET /.well-known/oauth-protected-resource/mcp` | 上と同じ（MCP の URL の後ろに付けて探す AI 向け） | 不要 |
| `GET /.well-known/oauth-authorization-server` | RFC 8414。登録・許可・トークン・取り消しの場所、PKCE は S256 だけ、`token_endpoint_auth_methods_supported: ["none"]`、`client_id_metadata_document_supported: true`（CIMD） | 不要 |
| `GET /.well-known/openai-apps-challenge` | ChatGPT のアプリの一覧に載せるときのドメインの確かめ。秘密 `OPENAI_APPS_CHALLENGE`（User が入れる）の文字だけを text/plain で返す。入れるまでは404 | 不要 |
| `POST /oauth/register` | RFC 7591。AI のアプリが自分を登録する（`redirect_uris` は https か http の localhost・127.0.0.1、5つまで）。`client_id`（`pcl_…`）を返す（201）。IP ごとに1時間（`REGISTER_WINDOW_MS`）60回（`OAUTH_REGISTER_MAX_PER_IP`）まで（超えたら429）。30日使われずつながっていない登録は日次で消す | 不要 |
| `GET /oauth/authorize` | 利用者のブラウザが来る。`client_id` が https の URL（CIMD）なら、その説明の JSON（5KB まで・5秒・転送はたどらない）を取り寄せ、中の `client_id` が URL と同じで戻り先が決まりに合えば控える（読めなければ400。IP ごとの数は登録口と同じ）。アプリと戻り先が合わなければ400（戻り先へ送らない）。PKCE（S256）が無い・`resource` が違うなどは戻り先へエラー。正しければ控え（10分・`OAUTH_REQUEST_TTL_MS`）、アプリの `?ai-connect=<oar_id>`（`ALLOWED_ORIGIN` の最後）へ302 | 不要（許可はアプリで管理者が押す） |
| `POST /oauth/token` | フォームで受ける。`resource` が来たらこの MCP の入口だけ（違えば `invalid_target`）。`authorization_code`（code・PKCE・戻り先・client_id を照らす。code は1回だけで、2回目はその許可のトークンを止める）と `refresh_token`（使うたびに替える。使い終えたものが60秒（`OAUTH_REFRESH_REUSE_GRACE_MS`）より後にまた来たら、その接続を取り消す）。アクセストークンは1時間（`OAUTH_ACCESS_TTL_S`）、リフレッシュは30日 | 不要（code か refresh_token が鍵） |
| `POST /oauth/revoke` | RFC 7009。フォームで `token`・`client_id`。渡したアプリからのリフレッシュトークンなら接続ごと、アクセストークンならその1つを止める。知らないトークンでも200（`token` が無ければ400） | 不要（トークンが鍵） |

### Room / utility

| Method / path | 現行contract | Auth / guard |
|---|---|---|
| `GET /room/:code/ws` | WebSocket upgrade。join成功前はping以外を拒否 | store存在gate + join時のD1 token/session条件 |
| `POST /store/:code/feed/ticket` | 店に1本の常時接続（SYNC-2）の切符 `{ticket}`。1回だけ・60秒。body `{by,byId}`（オーナーの在席の名前）。Worker が `FEED` を持たないときは 404 `feed_unavailable` | `verifyStoreAccess`（PIN のある店はトークン必須） |
| `GET /store/:code/feed?t=:ticket` | WebSocket upgrade（`StoreFeedDO`・`feed:<code>`）。届くのは `{type:'hello',presence}` と `{type:'changed',kinds:['tasks'\|'checklists'\|'rooms'\|'stock'\|'orders']}` だけ（中身は流さない）。つないでいる間は在席（work_sessions）を DO が書く。`ping` には DO を起こさず `pong`。業務・定期・チェック表への書き込みが 2xx で終わると Worker が知らせる | 切符（使い切り） |
| `GET /room/:code/status` | item/order件数、participants、room状態 | store存在 + IP probe制限 |
| `POST /room/:code/dissolve` | `{hostToken}`一致でroom破棄 | store存在 + DO hostToken |
| `GET /room/:code/result?s=:sessionId` | 指定した完了結果を3日間返す。数量、単価、小計、合計金額、参加者別金額、前回比較に必要な直前候補を含む。共有URLを受け取った人は店舗の在庫金額を閲覧できる | 無認証。店舗code + session UUIDのURLが鍵 + IP probe制限 |
| `GET /img/:code/:id/:t\|f` | R2の一覧用thumbまたは拡大用fullを返す。一覧用が無ければ（AI が付けた画像は full だけ）full を返す。1年immutable cache。共有結果には現在画像参照を含めない | 無認証。店舗code + 推測困難な128-bit image idがURLの鍵 |
| `GET /api/push/vapid-key` | `{key}` | 不要 |
| `GET /health` | text `OK` | 不要 |

`POST /pdf`（サーバーでのPDF解析）は2026-10-08に廃止しました（User決定・DS-07）。AppのPDF取込は
`pdfjs-dist`による端末内の解析だけです。想定外の例外の500は`{ code:'internal_error' }`と定型文だけを返し、
内部のメッセージはlogにだけ残します。

### Plan / trial

- 通常Workerの新規登録は`plan=free`。分離Pro Review環境だけ`DEFAULT_STORE_PLAN=pro`です。
- backend entitlementは保存planを`free|pro`へ正規化しますが、trialは常に
  `inTrial=false` / `trialEndsAt=null`で、Stripe/webhook/subscription処理はありません。
- migration 0009は適用時点の既存storeを`pro`へ更新するため、DB上の既存値まで一律Freeとは断定しません。
- 通常AppはAPI entitlementを機能gateへ保存せず、Pro Review用build変数以外をFree表示にします。
  ただし2026-08-30のUser判断により`DEFAULT_LIMITS_ENFORCED=false`で、2台・150品目・履歴3回の
  client制限も現在は無効です。serverもこれらの上限を強制しません。

### Known gaps

| Task | API上の未解消事項 |
|---|---|
| [SEC-005](quality-foundation/tasks/SEC-005.md) | `/auth/register`のbot対策方針（IPレート制限とlegacy `/store/create`廃止は2026-10-08実装済み） |
| DATA-001 / [DATA-002](quality-foundation/tasks/DATA-002.md) / IMPORT-001 | 原子性、sessionId履歴、取込契約の実装レビューは完了。release candidateの実D1・別browser・主経路確認は`WEB-07`に残る |
| [WEB-001](quality-foundation/tasks/WEB-001.md) | canonical/CORS/Pages、本番での E2E/smoke（本番 migration は 0053 まで適用済み・2026-12-08） |

### 将来A1（現行APIではない）

[D-021](quality-foundation/decisions/D-021.md)で採用された
Android app内登録起点の14日trialと、Web Stripe契約を同一accountへ反映するserver entitlementは未実装です。
Web登録者へのtrial、Stripe/backendのrelease順、trial起算・再登録防止・grace、価格/上限は未決であり、
このbaselineのendpoint contractには含めません。

