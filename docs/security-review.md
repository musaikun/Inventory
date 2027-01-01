---
summary: 実装済みのセキュリティ境界と残りの穴の台帳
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
  - worker/src/tokenRotation.ts
  - worker/src/rateLimiter.ts
  - app/public/_headers
  - worker/src/mcpRoutes.ts
reviewed: 2027-01-01
---

# セキュリティレビュー — 飲食店棚卸システム

| Field | Value |
|---|---|
| Status | **Current security baseline**。W1 Web Free版は未公開判定 |
| Role | 実装済みsecurity境界と、Web公開前に閉じるgapの台帳。公開可否は[Web release gate](quality-foundation/web-release-readiness.md)を正とする |
| Source of truth | Worker/App code、migration、関連test、[task board](quality-foundation/task-list.md)、[decisions](quality-foundation/decisions.md) |
| Last verified | **2026-12-10 / `develop@cf501b1f`**（App 0.284.18・migration 0053。本番 Worker は 2026-12-08 apply の `a3aa5ad0`（migration 0053 まで）。production状態はrelease前に再probeする） |

## 現行baseline

### 実装済みの境界

| 境界 | 現行実装 | 根拠 |
|---|---|---|
| PIN / token | 新規PINはPBKDF2-SHA-256（100,000反復・random salt）。旧SHA-256はlogin成功時に移行。Bearer tokenは30日（`TOKEN_EXPIRY_MS`）。**毎日入れ替え**（応答の `X-Auth-Token`）、古いものは数分だけ使え、その後に使われたら同じ流れ（family）を全部失効（D-058・[`tokenRotation.ts`](../worker/src/tokenRotation.ts)）。オーナーのlogin成功時はオーナーの既存token（`staff_id IS NULL`）を失効。2026-10-08からD1にはtokenのSHA-256（`h1:`）だけを保存し、生で保存した旧tokenは失効まで併用で照合（保存値そのものは照合に使わない）。**Workerを2026-10-08以前の版へ戻すと、それ以降に発行したtokenは無効になり再ログインが要る** | [`authHandler.ts`](../worker/src/authHandler.ts) |
| 新規登録 | **停止中**（D-056: `REGISTRATION_CLOSED = "1"` で `POST /auth/register` は 403。再開は User の許可）。開けたときの制限は下の行 | [`wrangler.toml`](../worker/wrangler.toml)、[`index.ts`](../worker/src/index.ts) |
| 総当たり | 店舗単位15分（`LOGIN_WINDOW_MS`）5失敗（`LOGIN_MAX_FAILS`）、IP単位15分（`IP_RATE_WINDOW_MS`）30失敗（`IP_MAX_FAILS`）、登録はIP単位1時間（`REGISTER_WINDOW_MS`）5回（`REGISTER_MAX_PER_IP`・成否を問わず）。AI のアプリの登録（`/oauth/register`）はIP単位1時間60回（`OAUTH_REGISTER_MAX_PER_IP`・成否を問わず）。rate-limit table障害は補助制御としてfail-openだが、認証・店舗存在・host権限のD1照会はfail-closed | [`constants.ts`](../worker/src/constants.ts)、[`rateLimiter.ts`](../worker/src/rateLimiter.ts)、D-015 |
| HTTP tenant境界 | PIN設定店舗のconfig/inventory/history/room/orders/movementsは同店舗Bearerを要求。sessions/pushはstrict auth。order ownerは事前確認とconditional upsertで越境更新を拒否 | [`index.ts`](../worker/src/index.ts)、[`storeDataRoutes.ts`](../worker/src/storeDataRoutes.ts)、[`storeHandler.ts`](../worker/src/storeHandler.ts) |
| スタッフの権限 | オーナー・管理者・スタッフ。スタッフは5つのまとまり（在庫管理・タスク管理・データの更新・レポート・他の人が登録した業務の編集）のオン・オフ。App と Worker が同じ [`shared/permissions.ts`](../shared/permissions.ts) を読み、店舗データの経路にもかける（D-032）。店の削除はオーナーだけ（D-031） | [`staffHandler.ts`](../worker/src/staffHandler.ts)、[`shared/permissions.ts`](../shared/permissions.ts) |
| WebSocket | Workerがactive店舗をD1確認してからDOへ転送。join前はping以外を遮断し、PIN設定店舗のhost再発行は同店舗Bearer必須。D1障害・binding欠落は503/auth失敗で閉じる。1接続 2秒に20通（`WS_RATE_MAX_MSG`）、id の付いた在庫の変更は別に100件（`WS_RATE_MAX_CHANGES`）まで。`hostToken`・旧形式PINハッシュの比較は時間一定（[`safeCompare.ts`](../worker/src/safeCompare.ts)・CF-001） | [`RoomDO.ts`](../worker/src/RoomDO.ts)、[`RoomDO.joinAuth.test.js`](../worker/src/RoomDO.joinAuth.test.js) |
| guest data | 進行中WSのguest configから単価を除去し（キーごと。2026-10-08から金額を見られないスタッフのhostにも）、未参加socketにはbroadcastしない。金額（`money`）の無いスタッフにはHTTPでも単価・在庫金額を返さない。完了後の共有resultはUser判断により単価・小計・合計金額を含む。店舗code + session UUIDのURLを知る人が3日間閲覧できる | [`RoomDO.ts`](../worker/src/RoomDO.ts)、[`storeHandler.ts`](../worker/src/storeHandler.ts)、`room-url-design.md` |
| account削除 | Bearer + PIN + 店舗code + UUID requestId。削除中は通常accessを遮断し、stock/order DOの接続・alarm・storageを破棄後、D1関連data/tokenをbatch削除。匿名receipt/tombstoneは7日 | [account deletion contract](quality-foundation/account-deletion-contract.md)、[`accountDeletion.ts`](../worker/src/accountDeletion.ts) |
| 店の常時接続 | `StoreFeedDO` は「変わった」の知らせだけを流し、中身を流さない（止めたスタッフがつながったままでも読める物は増えない）。接続は切符（`POST /feed/ticket`）で、トークンを URL に出さない | [`StoreFeedDO.ts`](../worker/src/StoreFeedDO.ts)、[`sync-spec.md`](sync-spec.md) |
| 記録の信頼性 | 変更は「誰が・いつ・何を・前→後」を追記だけの表に（D-054）。完了した記録はハッシュの鎖で封をし、端末にも控え（D-063）。時刻はサーバー（D-055） | [`changeLog.ts`](../worker/src/changeLog.ts)、[`ledgerSeal.ts`](../worker/src/ledgerSeal.ts)、[`shared/ledgerHash.ts`](../shared/ledgerHash.ts) |
| エラーの収集 | 画面とサーバーの例外を自前の `POST /errors` へ（外部サービスに送らない）。入力の中身は送らず、トークン・メール・長い数字・店舗コードは端末とサーバーの両方で伏せる。1起動20件・IPごと15分30回・30日で消す（D-057） | [`errorLog.ts`](../worker/src/errorLog.ts) |
| 運用の読む口 | `GET /ops/errors` はエラーの要約だけを返す（店舗コード・端末の情報なし）。鍵 `OPS_READ_KEY` は Worker の secret と GitHub の secret だけに置き、比べるのは同じ時間で（SHA-256 の差）。鍵の無い環境は404、IPごと15分10回まで。公開リポジトリの issue には件数だけを書く（HARN-001） | [`opsErrors.ts`](../worker/src/opsErrors.ts)・[`ops-report.mjs`](../scripts/ops-report.mjs) |
| payload / Push | json 1MB・設定 1.5MB（組み立てた全体 3MB）のguard（`constants.ts`）。Pushはstrict auth、8KiB、HTTPS endpoint/key形式、owner境界。`/pdf`は2026-10-08廃止 | [`index.ts`](../worker/src/index.ts)、[`storeStaffRoutes.ts`](../worker/src/storeStaffRoutes.ts)、[`storeHandler.ts`](../worker/src/storeHandler.ts)、[`pushHandler.ts`](../worker/src/pushHandler.ts) |
| AI の入口（MCP） | `POST /mcp` は店ごとの AI 用の鍵（`pak_`）か OAuth のトークン（`pat_`）だけで入れる（ログインの Bearer は401）。D1 にはハッシュだけ。使える道具は鍵で選んだまとまりだけ（一覧は全部見せ、呼んだときに許可を見る）で、店の境界は鍵の店に固定。足すのが基本（やること・品目・入庫）。直せるのは業務（やること・定期・チェック表・お気に入り。別のまとまり `tasks.edit`・画面と同じ保存の規則・済んだ・消した・管理者だけのものは不可・User 2026-12-16）と品目の画像（差し替えは明示のときだけ・前のファイルは残す）だけで、消す・完了・スタッフ・店の設定は渡さない。1鍵1分60回（`AI_KEY_CALLS_PER_MIN`）・本文256KB（`MAX_MCP_BODY_BYTES`）。許可の画面は戻り先で Claude・ChatGPT の公式を見分け、それ以外は印が無いと押せない。AI がしたことは記録に「鍵の名前（AI）」で残る。つなぐときは全部の道具を許し（User 2026-12-15・持ち主の判断。つなげるのは管理者だけ）、狭めるのはあとから管理者がメニューで。品目の画像（`items.image`）は AI が渡した https の URL を Worker が取り寄せる: IP の直書き・内向きの名前・番号付きは受けず、転送先も確かめ、5秒・700KB（`IMAGE_MAX_BYTES`）で打ち切り、JPEG・WebP を中身で見る。店ごとに1時間60枚（`AI_IMAGES_PER_HOUR`）。URL のクライアント ID（CIMD）は https の説明を5KB・5秒で取り寄せ、中の ID と戻り先を確かめる。使い終えたリフレッシュトークンの使い回しは接続ごと止める。詳細と残りの心配は [mcp-server.md](mcp-server.md) の6 | [`mcpRoutes.ts`](../worker/src/mcpRoutes.ts)・[`aiKeys.ts`](../worker/src/aiKeys.ts)・[`oauthTrust.ts`](../worker/src/oauthTrust.ts)・[`oauthCimd.ts`](../worker/src/oauthCimd.ts) |
| 品目写真 | upload/deleteはstrict同店舗Bearer。thumb 64KiB/full 700KiB、JPEG/WebPの実byteを検証し、非公開R2へ保存。readは`<store>/<128-bit id>/<variant>`を鍵とする無認証URLで1年cache。account削除は店舗prefixをpurgeする | [`imageHandler.ts`](../worker/src/imageHandler.ts)、[`imageHandler.test.js`](../worker/src/imageHandler.test.js) |
| browser policy | Pages sourceにCSP、HSTS（1年）、`nosniff`、frame拒否、referrer/permission policyがある。scriptはself、接続先はWorker、weather、PostHog EUへ限定 | [`_headers`](../app/public/_headers) |
| PostHog | SDKは3つのbuild条件（enabled/key/EU host）と明示同意が揃う場合だけ遅延初期化し、custom event/property allowlistを二重検証。自動capture/replay/error/logはoff | [`analytics.ts`](../app/src/utils/analytics.ts)、[`PRIV-001`](quality-foundation/tasks/PRIV-001.md) |

### repository CORSとproduction確認

- repositoryの`isAllowedOrigin()`はallowlist完全一致、旧project suffix、localhostだけを許可し、
  未知Originを403で拒否する。許可Originだけを`Access-Control-Allow-Origin`へ反映する回帰testがある。
- `worker/wrangler.toml`は`inventory-app-c40.pages.dev`、`develop.inventory-app-c40.pages.dev`を
  明示allowlistへ含める。2026-08-29の記録では固定originとpreview originの200を確認した。
- これは現在のrelease candidateのproduction証拠ではない。canonical確定後、対象SHAのWorker deployと
  許可/拒否Originの実probeをWEB-02で再実行する。

## Web公開前の既知gap

| 優先 | Gap / release影響 | 追跡先 |
|---|---|---|
| P0 | canonicalとrelease candidateを固定し、productionの許可/拒否Originを対象SHA付きで再確認していない | [`WEB-001`](quality-foundation/tasks/WEB-001.md) / WEB-02 |
| P1 | `/auth/register`のbot対策がない（IPごと1時間5回の制限とlegacy `/store/create`廃止は2026-10-08実装）。**今は登録自体を止めている**（D-056）ので、開ける前に決める | [`SEC-005`](quality-foundation/tasks/SEC-005.md) / WEB-05 |
| P1 | 共有resultは無認証URLで金額を含む。UI・privacy・運用説明を一致させ、URL漏洩時の扱いをrelease確認する | `DOC-002` / WEB-09〜10 |
| P1 | 品目写真readは認証なしで、推測困難なURLをaccess境界とする。production R2 binding、別店舗upload/delete拒否、URL漏洩、account削除後404を実環境で確認していない | [`WEB-001`](quality-foundation/tasks/WEB-001.md) / WEB-09〜10 |
| P1 | 固定Free上限はApp/Workerとも無効。公開規約・画面文言・release contractを同じ状態に保つ | [`WEB-001`](quality-foundation/tasks/WEB-001.md) / WEB-06 |
| P1 | DATA-001/002・IMPORT-001の原子性/履歴修正は完了したが、release candidateの実D1・別browser確認は未完 | [`WEB-001`](quality-foundation/tasks/WEB-001.md) / WEB-07 |
| P1 | observability設定・セキュリティイベントの構造化log・masking は実装済み（`wrangler.toml` の `[observability]`・[`securityLog.ts`](../worker/src/securityLog.ts)）。閲覧owner、alert/通知先が未決 | [`OPS-001`](quality-foundation/tasks/OPS-001.md) / WEB-08 |
| 対応済み | soft auth経路のスタッフ権限（2026-11-02 D-032）: `GET /history`=`report`か`count`、`POST /history`=`stock.finish`、`PUT /inventory`=`count`、`POST /orders`=`order.draft`、`POST /movements`=`move`か`item.admin`。account削除はオーナーだけ（D-031）。本番 Worker へ反映済み | [`DOC-004`](quality-foundation/tasks/DOC-004.md) |
| P1 | 本番の D1・Worker は `production-backend.yml` で migration 0053 まで適用済み（2026-12-08）。登録→同期/再接続→別browser履歴→削除を1本で通す E2E は未完（関門の E2E は部分ごと） | [`WEB-001`](quality-foundation/tasks/WEB-001.md) |
| P2 | 依存の自動監視（Dependabot・`npm audit`）が無い。上流の変化は `upstream-watch.yml` が週1で issue にまとめる | DEP-001（[task-list](quality-foundation/task-list.md)）・[`non-functional.md`](non-functional.md) |
| 対応済み | Appの`pdfjs-dist`の既知の脆弱性（GHSA-hq66-cqwq-w95j、5.6.83〜6.2.107）は、2026-12-21 に 6.5.438 へ上げて解消（User「pdfjs-dist を6に上げて」）。対応ブラウザを狭めないよう legacy build を読む。前提（PDF内スクリプトを有効にした注釈レイヤー、スクリプトを許すCSP）に当たらないことは引き続き`pdfjsOptions.test.js`で固定。`quality/accepted-risks.json` の受容も同日外した（User「外して」） | `proposals.md` |
| P1 | W1 release buildでPostHog用変数を無効のままbuildし、artifactから外部通信が無いことをnetwork確認していない | [`PRIV-001`](quality-foundation/tasks/PRIV-001.md) / WEB-09〜10 |

2026-12-10 の照合は文書とコードの読み合わせだけ（test・remote probe は再実行していない）。
remote事実は [WEB-001 read-only preflight](quality-foundation/tasks/WEB-001.md) と `production-backend.yml` の実行履歴を参照する。

## 参考snapshot（旧監査本文）

以下は作成時点の監査記録として保持する。現行baselineと矛盾する場合は上のbaseline、code、
現行taskを優先する。特に旧S-Aの「D1障害時fail-open」はD-015と現行codeにより
**fail-closedへ置換済み**。旧CORSのproject suffix、PostHog状態、固定test件数も現況ではない。

多店舗展開前のセキュリティチェックリスト。
「対応済み」と「残課題」を一目で把握できるよう管理する。

---

## 対応済み ✅

### S-01 ログイン総当たり対策
- **リスク**: PIN 4桁 × 高速ハッシュ × 試行制限なし → 数秒で突破可能
- **対策**: `login_attempts` テーブルで失敗回数を記録。15分以内に5回失敗で429ブロック。成功でクリア
- **実装**: `authHandler.ts` / migration `0003_login_attempts.sql`
- **テスト**: `authHandler.test.js` — 3ケース

### S-02 データ系APIの後方互換ソフト認証
- **リスク**: `config` / `inventory` / `history` / `room` が店舗コードだけで誰でも読み書きできた
- **対策**: `verifyStoreAccess` — PIN設定済み店舗はBearerトークン必須。レガシー（PIN未設定）店舗は従来通り許可
- **実装**: `authHandler.ts` + 経路の表（`routeTable.ts`・`index.ts`）の店の経路の前のゲート（`routeGuards.ts`）
- **テスト**: `authHandler.test.js` — 4ケース

### S-03 ペイロードサイズ上限
- **リスク**: サイズ無制限のJSONをPUT/POSTしてD1容量を圧迫する経済的DoS
- **対策**: `config` / `inventory` / `history` の書き込みを約1MB（1,000,000文字）で制限。超過時は413
- **実装**: `storeLimits.ts` `_tooLarge()` + 各ハンドラの先頭でチェック
- **テスト**: `storeHandler.test.js` — 5ケース
- **2026-12-12 更新（SEC-05）**: 経路ごとに上限がばらつき、上限の無い経路もあった。Worker の入口（`bodyLimit.ts` の `guardBody`）で、
  認証・D1・DO・R2 より前に全経路の本文を上限まで読んで、超えたら413で断る（経路の形で上限を選ぶ。足した経路にも効く）。
  `bodyLimit.sqlite.test.js` が Worker の全経路へ上限を1バイト超える本文を送り（Content-Length あり・なし）、413 と何にも触れていないことを見る

### S-05 ✅ HTTPレート制限（IPベース）
- **リスク**: `/auth/login` の店舗単位制限（S-01）は店舗コードを変えながらの総当たりに無力だった
- **対策**: IP単位の失敗カウント（15分窓・30回）。超過で429。`kind='login'` と `kind='probe'` を独立管理
- **実装**: `rateLimiter.ts`（`clientIp` / `isIpBlocked` / `recordIpFail`）+ ログインの経路（`index.ts` の経路の表） + migration `0005_ip_attempts.sql`
- **テスト**: `rateLimiter.test.js` 8ケース + `index.test.js` 統合6ケース

### S-06 ✅ ルームコード総当たり対策
- **リスク**: ルームコード（24^6 ≈ 1.9億通り）をWebSocket接続で総当たりするとゲストとして入室可能。DO起動コストも攻撃者に握られていた
- **対策**:
  1. `/room/:code/(ws|status|dissolve)` で店舗コードの存在を Worker 層（D1）で先に確認。存在しなければ404で **DOを起動させない**
  2. 存在しないコードへのアクセスを IP 単位で記録（`kind='probe'`）。15分窓30回で429
- **実装**: ルームの経路の共通ゲート（`index.ts` の経路の表・`routeGuards.ts`） + `rateLimiter.ts`
- **テスト**: `index.test.js` — 404/DO非到達・転送・記録・429・別IP非ブロック

### S-A ✅ ホスト乗っ取り（DOトークン復旧の認可強化）
- **リスク**: `RoomDO` の join は hostToken 不一致でも「空室 / 同一deviceId / 他にホスト不在」のいずれかで
  トークンを再発行しホスト承認していた。店舗コードを知る第三者（招待URLを受け取った元ゲスト等）が
  正規ホストのオフライン中に `role: 'host'` で接続するだけで、在庫・**単価**・監査ログ・チャットの取得と
  ルーム解散が可能だった。②の deviceId は自己申告のため詐称も可能
- **対策**: PIN設定済み（保護）店舗はホスト権限の（再）発行に **D1認証トークンの検証を必須**化。
  ブラウザ WS はヘッダを付けられないため、認証トークンは join メッセージに載せ（WSS暗号化）、
  DO は自分の店舗コード（URLパス由来・Worker で存在検証済み）に対して `verifyAuthToken` で照合する。
  hostToken 一致の再接続は従来どおり高速パス（D1照合なし）。レガシー（PIN未設定）店舗は後方互換で
  従来のトポロジ判定を維持。D1障害時はフェイルオープン（レガシー扱い）で可用性を優先
- **実装**: `roomConfig.ts`（`canGrantHost`）・`roomAuth.ts`（`isStoreProtected` / `hostAuthOk`）・`roomJoin.ts`（ホストの join）・`RoomDO.ts`（fetch で店舗コード記録）、
  `authHandler.ts`（`verifyAuthToken` 分離）、`useSync.js`（ホスト join に `authToken` 同梱）
- **テスト**: `RoomDO.hostAuth.test.js` — 保護店舗8ケース（認証必須の確認）／レガシー後方互換

---

### S-04 ✅ PINハッシュ強化（PBKDF2）
- **リスク**: 旧実装は SHA-256(shopCode:pin)（高速ハッシュ・saltは公開情報の店舗コードのみ）。
  D1流出時に全店舗のPINが総当たりで即割れる。S-01/S-05 のオンライン制限をかいくぐれた場合も脆弱
- **対策**: PBKDF2（`crypto.subtle.deriveBits`・SHA-256ベース・100,000反復・16バイトのランダムsalt）へ移行。
  保存形式 `pbkdf2$<iter>$<saltB64>$<hashB64>`。照合は定数時間比較（`bytesEqual`・`worker/src/safeCompare.ts`）
- **透過移行**: 新規登録は即PBKDF2。既存の旧SHA-256店舗は**次回ログイン成功時に自動で再ハッシュ**して
  `stores.pin_hash` を更新（ユーザー操作・強制ログアウト不要）。反復回数を将来引き上げた場合も同経路で更新
- **実装**: `credentials.ts`（`_hashPin` / `verifyPinHash` / `_legacySha256`）・`authHandler.ts`（login の rehash）、`constants.ts`（`PBKDF2_ITERATIONS`）
- **テスト**: `authHandler.test.js` — PBKDF2形式・衝突しない・旧hash移行成功・誤PINは非移行
- **残**: PIN 4桁の空間は依然 10^4。総当たりスプレー（1234等×全店舗）への追加対策（6桁化 or 頻出PIN拒否）は別途検討
- **2026-11-10 更新（D-036）**: オーナーも6桁・弱い並びを拒否（スタッフと同じ `pinProblem`）。4桁の既存店は、4桁で初めてログインしてから30日のうちに `/auth/pin` で6桁へ（期限後もログインはでき、アプリが変更の画面で止める）。`/auth/pin` の今の番号の間違いはログイン失敗と同じ店舗・IP の回数に数える

### S-10 ✅ クロスアカウントのデータ漏洩（同一ブラウザでの残存）
- **リスク**: 品目マスタ・棚卸・発注・入出庫・履歴・辞書が shopCode で名前空間を分けない
  固定 localStorage キー（`inventory_config_v1` 等）＋モジュールスコープのメモリに保持され、
  `logout()` は認証キーのみ削除・`login()` は新 shopCode を設定するだけ。さらに発注は
  `applyRemoteOrders` がマージ、入出庫は D1 非同期で localStorage 専用。結果、**同一ブラウザで
  アカウントを切り替えると前アカウントの全データが見えてしまう**（実報告あり）
- **原因の切り分け**: サーバー(D1)は全クエリ `WHERE shop_code = ?` でテナント分離済み。
  入出庫（サーバーに存在しない localStorage 専用データ）まで漏れていた事実が、原因が
  **クライアントのローカル永続化**であることの決定的証拠
- **対策**: 「この端末の業務データが属する店舗」を示す `_data_owner` マーカーを導入。
  ログイン/登録時に `_data_owner`（無ければ直前の `_shop_code`）と異なるアカウントなら、
  前アカウントのローカルデータ（メモリ＋localStorage）を全消去してから新アカウントを確立する。
  対象: config/inventory/orders/movements/history/aliases/master/進行中セッション/下書き/
  ホストトークン/同期セッション/PDFレシピ。端末固有設定（deviceId/deviceName/UI設定）は保持
- **実装**: 各 composable の `resetLocalData()`、`composables/accountData.ts`
  （`clearLocalAccountData`）、`useAuth.ts`（`_ensureAccountData` / `setAccountResetHandler`）、
  `App.vue`（ハンドラ登録）
- **テスト**: `accountData.test.js` — 全消去・別アカウント切替で消去・同一アカウントは保持・
  旧インストール移行
- **残（別対応）**: ①入出庫は D1 非同期のため、切替時に消えると復元不可 → 入出庫の D1 同期が必要
  （耐久性・分離の両面）。②`tanaoro_push_subscribed` はアカウント跨ぎで残り、プッシュの
  宛先ズレの可能性（表示漏洩ではない）。③プレーンなログアウトでは消さない設計（同一アカウント
  再ログイン時のローカル専用データ保持のため）。共有端末での「ログアウト後・未ログイン時」の
  残存は入出庫の D1 同期後にログアウト全消去へ引き上げる
  → **2026-07-21: 入出庫の D1 同期が実装され前提が揃った。ログアウト全消去への引き上げは実施可能・未着手**

---

### S-07 ✅ CSP（XSS時のトークン漏洩・外部通信制限）（2026-07-21）
- **対策**: `app/public/_headers` に CSP。`script-src 'self'`（インライン無し確認済み）、
  `connect-src` は self＋Worker(https/wss)＋Open-Meteo＋BigDataCloud＋PostHog に限定。
  Strict-Transport-Security（max-age 1年・2026-12-11）/ X-Content-Type-Options / X-Frame-Options: DENY / frame-ancestors 'none' / Referrer-Policy /
  Permissions-Policy（geolocation/camera/microphone=self）も付与。
- **検証**: dist を CSP ヘッダ付き配信で実ブラウザ起動 → CSP違反0・正常mount。
- **残**: トークン保存方式の強化（httpOnly Cookie 等）は S-H と併せ将来。

### S-E/S-08 ✅ CORS フェイルクローズ（2026-07-21）
- **対策**: `isAllowedOrigin()` 導入。本番/プレビュー（*.inventory-app.pages.dev）＋localhost＋
  ALLOWED_ORIGIN（カンマ区切り完全一致）のみ許可、他は 403。ACAO はワイルドカード不使用で
  許可 Origin を個別反映。Origin 無し（同一/WS/S2S）は許可。wrangler.toml を本番ドメインに設定。
- **テスト**: `index.test.js` — 許可/拒否/なりすまし/カンマ区切り/403 の6ケース。

### S-D ✅ /pdf のガード（経済的DoS対策）（2026-07-21）→ 2026-10-08 endpointごと廃止
- **2026-10-08**: User決定（DS-07）で`/pdf`と`worker/src/pdfParser.js`、Workerの`pdfjs-dist`依存を削除した。
  `pdfjs-dist` 5.6系の既知の脆弱性（GHSA-hq66-cqwq-w95j）をサーバー側に持たない。以下は当時の記録。
- **対策**: ①IPレート制限（kind='pdf'・15分/30回）②認証必須 ③サイズ上限5MB
  （Content-Length＋arrayBuffer.byteLength）。重い処理前に安価なゲートで弾く順序。
  現行クライアントはPDFをローカル解析するため本EPは未使用だがDoS面を塞ぐため強化。
- **テスト**: `index.test.js` — 401/413/200/429 の4ケース。

### S-G ✅ ゲストへ単価を渡さない（2026-07-21）
- **対策**: DOで接続ごとの `isHost` を見て、ゲスト宛送信は prices を空に
  （`_broadcastPriceAware`/`_stripPricesForGuest`）。storage には保持しホストは受領。
  result API の `_sanitizeForGuest` と同水準を WS 経路でも適用（C-02 の商業懸念も解消）。
- **テスト**: `RoomDO.prices.test.js` — 3ケース。

## 残課題（優先度順）

- ~~S-09 完了処理のトランザクション化~~: 解消（完了の session・明細・snapshot は1つの `db.batch`。sync-spec の既知gap）
- **記録の信頼性の残り**（REC-002・004・005 から移した）:
  - 端末からの操作ログの送信（`POST /store/:code/sessions/:id/audit`）は、ログインした人なら任意の行を足せる。ルームが D1 へ書くようになったので、ルーム経由の分は端末から足させない形にできる
  - 完了した棚卸の操作ログの指紋は完了の直後に作る。それより前（入力〜完了）の書き換えは見つけられない（D1 を直接さわれる人に限る）
  - 記録の封の照合は開くたびに少しずつ。記録が多い店では一巡に時間がかかる。封の値を外に示す仕組みは HACCP と一緒に考える

---

## デプロイ・テスト（現行）

- 本番の D1・Worker は `production-backend.yml`（preflight → apply、押すのは User）。`./scripts/deploy.sh` は本番手順に使わない（[`ci-cd.md`](ci-cd.md)）
- レート制限の表（`login_attempts`・`ip_attempts`）の障害は補助制御として**fail-open**、認証・店舗の存在・host 権限の照会は**fail-closed**
- セキュリティの回帰は Worker の unit（`worker/src/*.test.js`）と E2E の芯（`e2e/tests/core/`・認可・ルームの参加・アカウント）で見る。
  件数は固定しない（[`standards/testing.md`](standards/testing.md)）
- Worker の全経路は `worker/test/authzSweep.sqlite.test.js` が1つずつ、トークン無し・別の店のトークンで叩き、断る（DO・R2 にも届かない）ことを見る。
  鍵を持たずに呼べる経路（ログイン・招待・公開の結果・画像）は理由とその経路の鍵の検査を並べる。取り消し（止める・消す・権限を外す）は
  `authzRevocation.sqlite.test.js`。**経路を足したら authzSweep に1行足し、`quality/authz-cases.json` も直す**（足さないと品質の測定の G-SEC-4 が fail）
