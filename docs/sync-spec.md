---
summary: 同期（App・DO・D1）の責務・認可・既知の穴
status: 現行
covers:
  - app/src/composables/useSync.ts
  - app/src/composables/syncJoined.ts
  - app/src/composables/syncConnect.ts
  - worker/src/RoomDO.ts
  - worker/src/StoreFeedDO.ts
reviewed: 2027-01-01
---

# 同期アーキテクチャ仕様

| Field | Value |
|---|---|
| Status | **Current baseline**。W1 Web Free版の同期・認可境界。公開可否は[Web release gate](quality-foundation/web-release-readiness.md)を正とする |
| Role | App / Worker / Durable Objects / D1の責務と、実装済み境界・既知gapを結ぶ現行仕様 |
| Source of truth | [`useSync.ts`](../app/src/composables/useSync.ts)（接続と振り分けは `syncConnect.ts`、メッセージの処理は `sync*Msgs.ts`・`syncJoined.ts`。ルームから届いたメッセージは [`syncInbound.ts`](../app/src/composables/syncInbound.ts) が知っている種類だけ通す）、[`RoomDO.ts`](../worker/src/RoomDO.ts)（メッセージの処理は `room*Msgs.ts`・`roomJoin.ts`）、[`index.ts`](../worker/src/index.ts)、[`authHandler.ts`](../worker/src/authHandler.ts)、migration、関連test |
| Last verified | **2026-12-10 / `develop@c30fc0ec`**（App 0.284.17。repository baseline。production反映済みを意味しない） |

## 現行baseline

### 権限とdataの正

- `shopCode`は店舗account、room URL、DOのrouting keyを兼ねる。棚卸は`room:<shopCode>`、
  発注は`room:<shopCode>:order`の別DOへ分離する。
- active room中の共有在庫、発注数、config、recount flag、chat、audit、session状態は
  **RoomDO storage**が共有stateの正。参加済み権限はWebSocket attachmentの`joined`、
  `deviceId`、`tabId`、`isHost`を正とし、hibernation後も復元できる。
- account、Bearer token、店舗data、session一覧、完了明細はD1が正。localStorageは端末cache、
  host token、接続復元情報、未送信queueの一部を持つが、accountやserver entitlementの正ではない。
- 品目の変わらない ID は `config.itemIds`（名前 → ID）に持ち、config 同期で中継する。持たない古い端末の送信では中継しない（受けた端末が手元の対応を残す・ITEM-001）。
  品目ごとのまとまり `config.items` は**中継しない**（単価を含むため。受けた端末が表から作り直す・I-4b）。
- 品目写真のbinaryはR2、品目名から画像参照への対応は`config.images`に持つ。`config.images`は
  host/guestのconfig同期対象だが、単価と異なりguest向けsanitizeで除去しない。
- DOは一律20 device ID（`MAX_PARTICIPANTS`）、24時間inactivity TTL（`ROOM_TTL_MS`）、chat 200件（`MAX_CHAT_MESSAGES`）・
  audit 5,000件（`MAX_AUDIT_LOG`）を上限とする（値の正は `worker/src/constants.ts`）。
  この20台上限はroomの技術的上限で、plan-awareではない。固定Free上限は現在無効。

### 接続・join認可

1. Workerの`/room/:code/{ws,status,dissolve}` gateが、削除中でない店舗をD1で確認してから
   DOへ転送する。DB binding欠落、D1例外、店舗不明は503/404で閉じる。
2. WebSocket upgrade後も、`join`成功前は`ping`以外を`join_required`（1008）で拒否し、
   未参加socketへroom dataを配信しない。空`deviceId`、二重joinも拒否する。
3. PIN設定店舗のhost tokenが一致しない初回発行・復旧では、有効Bearer tokenと店舗codeの
   一致を必須にする。保護状態不明、DB欠落、D1例外は**fail-closed**。D1でPIN未設定と
   明示確認できたlegacy店舗だけ、従来のtopology判定を使う。
4. guestはactive sessionと一致する`joinSessionId`が必要。host-only操作はconfig、dissolve、
   session start/end、conflict lock、品目追加応答。単価を含みうるconfigはguest宛てに除去する。

根拠testは[`RoomDO.joinAuth.test.js`](../worker/src/RoomDO.joinAuth.test.js)、
[`RoomDO.hostAuth.test.js`](../worker/src/RoomDO.hostAuth.test.js)、
[`index.test.js`](../worker/src/index.test.js)。現在turnでは再実行していない。

### lifecycle・再接続

- hostは`join`後に`session_start`を送り、新規sessionでは在庫、発注、flag、configを保存して
  `session_started` snapshotを配信する。同一session IDの再開ではDOの既存stateを読む。
- guestの初回参加はlocal在庫/configをhost snapshotへ揃える。再接続は1.5 / 3 / 6 / 12 /
  30秒backoffで、品目ごとに「自分が変えたか」と「相手が変えたか」を見る（下の「在庫マージ」）。切断時点は**最初に切れた時点**で、再接続の失敗が続いても
  `joined`まで更新しない（2026-11-25修正。以前は失敗のたびに上書きし、その前のoffline入力が消えていた）。
- 競合（双方が変更し値が違う）はホストが解決する。ゲストは`conflict_notify`で**自分の名前**と自分・相手の値を送り、
  その品目をロックする。ロック中の品目に届いた`update`はホストの解決として当てる（新しい競合にしない）（2026-11-27修正）。双方更新かつ値が違う場合は
  conflict、localだけ更新なら再送、server値があればserverを適用する。
- 発注は在庫と異なり、参加・再接続時にDO snapshotを採用し、offline中のlocal発注編集を
  再送しない。
- `session_end`はDOの`isActive`をfalseにして通知する。恒久履歴のD1保存は別経路であり、
  DOの終了通知だけでは履歴dataの永続化成功を保証しない。
- **店のセッションはいつもルームに載る**（User決定 2026-12-08）。ログインした店の端末が棚卸・発注を始めたとき、
  または再開してライブなルームが無いとき（`/status` が読めて別のsession・非active）、`App.vue` の `_autoRoom` が
  ホストとして接続し、同じsession IDで`session_start`を送る。以前は「招待して始める」を選んだときだけルームを作り、
  ひとりで始めた棚卸にスタッフが入ると、端末ごとの別々の数・自分だけの履歴になり、片方の完了でもう片方が閉じなかった。
  `/status` が読めない（オフライン）ときは手元だけで続ける。自分しかいない間は画面を「ひとり」の見た目のまま
  （同期の帯を出さず「招待する」を出す）。
- 店の仲間（同じ店でログインしてホストとして同じルームにいる端末）は、ほかの端末の`session_ended(completed)`で
  完了を送らずにルームを離れてホームへ戻る（`_closeCompletedByOther`）。完了の要求中・完了済みの端末だけが従来どおり完了へ合流する。
- **ゲストの受付を止める**（User決定 2026-12-08）。ルームがいつもあるので、招待は QR・URL を出すだけ。以前の「受付終了」
  （ルームを解散）はやめ、ホストの`guests_closed{closed}`でDO storageの`guestsClosed`を立てる。立っている間はゲストの`join`を
  `error guests_closed`で断り、入っているゲストには`guests_closed`を送って外す。ホスト（店のスタッフ）は入れる。
  全員へ`guests_state{closed}`、`joined`にも`guestsClosed`。新しいsession IDの`session_start`で下ろす（同じIDの再開では残す）。
- **生存確認はDOを起こさない**（2026-12-08）。端末の25秒ごとの`{"type":"ping"}`は`setWebSocketAutoResponse`で`{"type":"pong"}`を返す
  （hibernationのまま・storageへ書かない）。ルームの寿命（24時間）は`alarm()`が参加中の接続の自動応答の時刻を見て、
  寿命の内なら延ばす。以前はpingのたびにDOが起き、alarmを書き直していた。

### account削除

- [account deletion contract](quality-foundation/account-deletion-contract.md)に従い、Worker内部header付きで
  棚卸・発注の2 DOへDELETEし、接続close、item request破棄、alarm削除、`deleteAll()`を行う。
- DO purge成功後にD1関連dataをbatch削除する。DOまたはD1失敗は成功扱いにせず、同じ
  `requestId`で再試行する。Appは削除成功時に同期socket、再接続timer、memory/local sessionを消す。
- 本番の D1・Worker への反映は `production-backend.yml`（User のボタン）で行う。どこまで出ているかは同 workflow の apply の実行履歴を正とする。

### 店で同時に触るもの（ルームの外・SYNC-1・D-053）

- 正はサーバー（D1）。端末は1件・設定を丸ごと送らず、**変えたところだけ**を送り、サーバーが今の値に重ねる。
- 業務（やること）: `changed`（変えた項目）と`base`（変える前に見ていた値）を送る。順番はサーバーの時刻（端末の時計は使わない）。サブタスク（`steps`）は1項目ずつ重ね、別の項目への✓・追加・削除はどちらも残す。
  別の項目なら両方残る。同じ項目は後の方を残し、返事の`conflicts`で知らせる。消されていたら`deleted:true`で知らせる。
  済み・取り消しは`doneAt`を変えた送信だけ（直す送信は済みに触れない）。
  端末が一覧を取りに行った後に手元で変えた・消した1件は、その一覧では上書きしない（`taskPending.ts`）。未送信のまま開き直しても同じ。
  消す送信が断られた・書かれなかったときは、端末の画面にも戻して知らせる。
  一覧の同期は、日付が古い業務でも直近120日に消した・終えたものを返す（長く進行中だったものを、ほかの端末に残さない）。
- 同じ日に同じ文面のまだの業務があれば、足すときに確かめる。
- ルーティンの✓: 1回押すごとに送る。届かなければ未送信の列（`mark`・表／日／回／項目ごとに最後の1つ）に残し、届いた一覧にも重ねて見せる（`checklistMarks.ts`）。
  印の時刻は押した時刻（`at`）。後から届いた✓は、先に付いた✓と、押した後に直された印を変えない。付けた本人のログイン中だけ送る。
- 設定: 端末はサーバーから受けて当てた設定と版（`_version`）を覚え、その差分だけを`POST /config/patch`へ送る。
  品目ごとの表は品目ごと、品目の並び・非表示は足し引き（並べ替えたときだけ順）、ほかはまるごと。
  その間に他の人が変えていれば、重ねた設定が返り、端末はそれに当て直して、送った後の手元の変更を重ね直す。
  版を知らない（古い Worker・まだ読んでいない）ときは丸ごとの PUT。
- すぐ届ける（店に1本の常時接続）は SYNC-2。設定（品目・並べ方・発注点・単価・権限）はリアルタイムにせず、開いたときに最新を読む。

### 同じブラウザの2つのタブ

- タブどうしは同じ localStorage を使う。棚卸の在庫は書く前に別のタブの分を品目ごとに重ね（新しい方・未入力に戻した時刻も見る）、
  書かれた知らせ（`storage`）・画面に戻ったとき・完了の直前にも取り込む（`inventoryTabs.ts`・`useInventory.ts` の `absorbOtherTab`）。同じ棚卸を開いているときだけ。
- 未送信の控え（`pendingSaves`）はタブの印つきで持ち、別のタブの分を消さない。閉じたタブの分は、次に開いた（読み直した）タブが引き取って送る。
- ルームには両方のタブがつながる。`join` にタブの印 `tabId` を付け、ルームは同じ `deviceId` でも別の `tabId` の接続を閉じない（`roomTabs.ts`）。参加者は端末で1人にまとめ、済み・名前は両方の接続に付ける。
  閉じるのは、同じタブのつなぎ直し・`tabId` を送らない古い画面・ping が150秒（`ROOM_TAB_STALE_MS`）途絶えた接続。1台10タブ（`MAX_TABS_PER_DEVICE`）を超えたら新しい方を `room_full` で断る。
- 中継には `fromTabId` が付く。同じ端末の別のタブの入力は、競合にも知らせにもせずそのまま当てる（同じ人なので）。在庫の中継の `at` はルームが受けた時刻。
- Worker が古い間（本番へ反映する前）は `tabId` を読まないので、2つのタブは交互につなぎ直す。入力は手元の重ね合わせで残る。

### 店に1本の常時接続（SYNC-2・D-053）

- 1店＝1つの Durable Object `StoreFeedDO`（名前 `feed:<店舗コード>`・`worker/src/StoreFeedDO.ts`）。端末は `app/src/composables/useStoreFeed.ts`。
- 流すのは「変わった」の知らせだけ。端末は受けたら今の読み込み（`pullTasks`・`pullChecklists`）で最新を取る。重ね方は SYNC-1 のまま。
  中身を流さないので、止めたスタッフがつながったままでも読めるものは増えない。
- 知らせを出すのは Worker の入口（`feedKindsFor`）: `/store/:code/(tasks|templates)…` → `tasks`、`/checklists…` → `checklists`。GET と 2xx 以外は知らせない。
- つなぐ: ログインした端末が切符をもらい（`POST /feed/ticket`）、`/feed?t=` でつなぐ（トークンを URL に出さない）。切符は DO のメモリ（DO が入れ替われば消え、端末がもらい直す）。
- 休止（Hibernation）の接続。`ping` は自動応答なので DO を起こさない。知らせを出すときだけ起きる。
- 端末: 画面が見えている間だけつなぐ。つながる（つなぎ直す）たびに両方を読み直す（切れていた間の取りこぼし）。切れたら 2・5・15・30・60秒の間でつなぎ直す。
  404（接続を持たない Worker）・401 ではつなぎ直さない。続けて来た知らせは 0.8秒まとめて1回読む。
- 店の削除で端末を切る（`closeStoreFeed`）。DO は保存を持たない。
- 段2（2026-12-04）:
  - ルーム: `RoomDO` が何かを流すたびに `rooms` を知らせる（3秒に1回までにまとめる）。棚卸・発注の回の作成・完了・再開・戻す・破棄（`/sessions…`。数えている途中の `/lines` は除く）も `rooms`。
    一覧の画面（`useSessionLauncher.startRoomPolling`）は、つながっている間は `rooms` と再接続（hello）のときだけ読み直し、毎分の見回りはしない（残り時間の時計だけ端末の中で進める。棚卸の有無をまだ確かめられていないときだけ読み直す・`stocktakeLock`）。つながらないときは今までどおり5秒。画面が見えない間はどちらも止め、戻ったら1回読む。
  - 在席: 切符をもらうときに誰か（スタッフはトークン、オーナーは端末名）を渡し、つないだら `work_sessions` へ「開いている」。DO の alarm が90秒ごとに延ばし（つないでいる人がいる間だけ）、
    その人の最後の接続が切れたら「閉じた」。ping（自動応答の時刻）が2分半ない接続は切れたものとして閉じる。`hello.presence` が true の間、端末は `POST /presence` を送らない（`usePresence.ts`）。
    ログインしていない接続（PIN のない古い店）は在席を持たず、今までどおり端末が送る。
- 段3（2026-12-04）: `stock`（入出庫・完了した棚卸の訂正 `/history`・過去の取込 `/imports`・回の完了と再開）、`orders`（発注の記録）。申し送り（`handoffs`）は2026-12-05にやめた。
  端末は `stock` で履歴（最後の棚卸）と入出庫を読み直し（App.vue）、`orders` で発注を読み直す。数えている途中の在庫（`PUT /inventory`）とルームの中は流さない（ルームが即時）。
- 知らせの種類と読み直し: `tasks`→業務、`checklists`→チェック表、`rooms`→一覧のルーム、`stock`→履歴＋入出庫、`orders`→発注。つながった（つなぎ直した）ときは全部を読み直す。

### 時計（CLOCK-001・D-055）

- 正しい時計はサーバー（Cloudflare の時計。NTP で世界の時刻に合っている）。Worker の応答にはすべて `X-Server-Time`（ミリ秒）が付く。
- 端末（`utils/clock.ts`）は、送った時刻・受けた時刻とこの値からずれを見積もり（往復10秒超は使わない）、端末に残す。
  記録に付ける時刻（在庫の`updatedAt`・備考・再カウント・入出庫・発注・業務・チェック表・設定の`hiddenAt`など）と「今日」（`localDateKey`）は、ずれを直した時刻。オフラインでも最後のずれを使う。
- サーバーは端末の時刻を受けるとき、1分より先の未来は今に丸める（`clampClientMs`・`clampClientIso`）。進んだ時計の値が「いつまでも新しい」にならない。前に入った未来の値も、在庫を重ねるときに丸める。
- 業務・チェック表の順番はサーバーの時刻だけで決める。チェック表は前に見ていた版（`baseUpdatedAt`）を送り、その間に他の人が直していたら上書きせず今の表を返す（`conflict:true`）。
- 在庫の控え（`store_inventory`）は、読んだ版のままのときだけ書く（重なれば読み直して重ね直す。4回でだめなら 409 `inventory_busy`）。

## 既知gapと追跡先

| Gap | 現状 | 追跡先 |
|---|---|---|
| Free接続上限 | Appの事前guardは新規端末のroom人数を信頼できず、DOはplanを見ず20台まで許可 | [`WEB-001`](quality-foundation/tasks/WEB-001.md) / WEB-06 |
| ~~履歴の端末依存~~（大部分解消） | 完了済み棚卸の明細は `GET /store/:code/sessions/:id/lines` で D1 から読める（端末に snapshot が無くても開ける・ゲストには出さない） | [`DATA-002`](quality-foundation/tasks/DATA-002.md) |
| ~~完了writeの部分失敗~~（解消） | 完了（session・明細・snapshot）、発注・入出庫の header/lines は1つの`db.batch`（2026-08）。2026-12-03に業務・設定・チェック表・印・スタッフの操作・参加申請・新規登録も、本体と変更の記録・付随する書き込みを1つの batch にした | `DATA-001` |
| ~~未送信queue~~（解消） | 未送信の保存は端末に残して再起動をまたいで再送し（`pendingSaves`）、断られた保存も残す（`rejectedSaves`）（2026-08） | [`DATA-002`](quality-foundation/tasks/DATA-002.md) |
| offline編集（発注） | 発注のoffline編集は、つながり直すと破棄される | 「発注数の同期」の注意 |
| 届いたかの確認 | 在庫の変更と競合の知らせは、返事・答えが来るまで送り直す。発注・備考・印には無い | 上の「発注数の同期」 |
| 2つのタブの同時入力 | 同じ人が2つのタブで、同じ品目を送信が行き違うほど同時に入れると、着いた順で決まる・片方のタブに古い数が残ることがある。人の手ではまず起きないので直していない | でたらめ操作の「何でもあり」で出る |
| 在庫の大きさ | 在庫を DO の1つのキー（`inventory`）に持つ。品目が非常に多い店での大きさは未計測 | task なし |
| hibernation | 品目追加要求のrequest先はmemory `Map`だけで、DO休止復帰時に失われる | [`DO-001`](quality-foundation/tasks/DO-001.md) |
| production証拠 | 関門（`e2e/tests/core/room-protocol.spec.js`・`room-converge.spec.js`・Miniflare）は参加の認可・ゲストの同期・ホストとゲストの再接続・切れている間の入力・同じ品目の同時入力の収束・操作ログまで（台帳 `quality/sync-cases.json`）。画面での競合の選び方は画面の E2E（関門外）。本番での CORS・smoke は未完 | [`WEB-001`](quality-foundation/tasks/WEB-001.md) |

直近のCI成功はsession logの対象commit・commandを参照する。
unit testの過去成功をproduction WebSocket / D1 / DO integration成功とは扱わない。

## 参考snapshot（旧詳細）

以下は既存の詳細説明を履歴として保持する。上のbaselineまたは現行codeと矛盾する場合は、
上のbaseline、code、現行taskを優先する。特に旧「3方向マージ」の削除推定は現行実装に無く、
削除tombstone問題は上記gapが正しい。

## メッセージフロー

```
クライアント → DO:   join / update / remove / order_update / order_remove / config /
                     session_start / session_end / dissolve / leave / ping /
                     recount_flag / note / rename / done / undone / typing /
                     message / message_delete / conflict_notify / conflict_lock /
                     item_add_request / item_add_response / guests_closed
DO → クライアント:   joined / update / remove / order_update / order_remove / participants /
                     session_started / session_ended / config_update / audit_entry /
                     message / message_deleted / recount_flag / note / item_add_response /
                     guests_closed / guests_state / account_deleted / dissolved / error / pong / rev
```
（2026-12-10 に `RoomDO.js` の `case` と送信 type から列挙。正は `_handleMessage`）

- 端末が接続を閉じたら、DO も閉じ返す（`worker/src/wsClose.ts` の `replyClose`。返さないと互換日が古い間は 1006 になりうる・CF-001）

- 在庫の版（SYNC-005）: `joined`・`session_started`・`update`・`remove` に `rev`、送った本人には `{ type: 'rev', rev }`。下の「在庫マージ」で使う
- 操作ログ（REC-002）: RoomDO は `audit_entry` を配るのと別に、同じ記録を D1 の `session_audit` へ書く。控え（DO storage に1件1キー `d1o:<id>`。D1 が長く落ちても値の大きさの上限に当たらない）に積み、
  メッセージを処理し終えるたびに書く。書けたものから控えから消す。24時間の片付け（alarm）と解散の前にも書き切り、書けなければ片付けを10分ずつ延ばす（6回まで）。
  その店にセッション行が無い記録は書かない。記録の id は `時刻-連番2桁+乱数10桁`（同じミリ秒でも重ならず、入れた順に並ぶ）

### ゲストからの申請（ホスト承認つき）

ゲストは品目リストを直接変えられない。変更は**申請 → ホストの承認**を通し、
承認された結果は config の配り直しで全員へ降りる。DO は中継だけを行い、何も書き換えない。

| メッセージ | 向き | 内容 | 備考 |
|---|---|---|---|
| `item_add_request`  | ゲスト → DO → ホスト | `requestId` / `name` / `unit` / `code` | DO が `fromDeviceId` / `fromDeviceName` を付ける |
| `item_add_response` | ホスト → DO → 申請者 | `requestId` / `approved` / `name` | **`isHost` で確かめる**。ホスト不在なら DO が `reason:'host_offline'` で即返す |

非表示の申請（`item_hide_request` / `item_hide_response`）は D-067（2026-12-05）でやめた。DO も中継しない
（参加済みなら黙って捨てる。未参加なら他の未知の type と同じく `join_required`）。
要らない品目はだれでも `config.hideCandidates` に「非表示の候補」として挙げ、品目整理で item.edit の人が隠す。

`requestId` → 申請元 WebSocket の対応は DO のメモリ（`_itemAddRequests`）に
持つ。hibernation で失われるが、失われた場合は申請が返らないだけで state は壊れない。

同じ品目へ複数人が申請したとき、DO は**それぞれの `requestId` に対して申請元へ返す**。
ホスト側は品目名でまとめて返すこと（1件にだけ答えると、もう一方は承認待ちのまま残る）。

## セッションライフサイクル

```
ホスト: createRoom() → _connect(shopCode) → join{role:host, hostToken}
          → session_start{sessionId, inventory, config}
          → session_end{status} → dissolve（任意）

ゲスト: joinRoom(code) → _connect(code) → join{role:guest}
          → joined{inventory, config, sessionId, ...}
          → session_started（ホストが開始したとき）
```

## ホスト認証

- 初回接続: DO が UUID トークンを発行 → DO storage + client localStorage に保存
- 再接続: join に hostToken を付与 → DO が照合 → 不一致は ws.close(1008)
- `_host_token_{shopCode}` キーで店舗ごとに localStorage 保存
- ゲストは招待の鍵（セッションID）を `_sync_session_v1` に残し、再読み込みのときにその鍵で参加し直す。`session_started` で ID が変わったら鍵も替える

## 在庫マージ（オフライン再接続）

品目ごとに「切れてから自分が変えたか」「切れてから相手が変えたか」で3方向マージする（SYNC-005・2026-12-08）:

- **相手が変えたか = ルームの版（`rev`）**。RoomDO は在庫を変えるたび（`update`・`remove`・新しい `session_start`）に版を1つ進め、
  品目に `rev` を持たせる。版は `joined`（今の版）・`update`/`remove`（他の人へ）・`rev`（送った本人へ）で届く。
  端末は最後に見た版を覚え、切れたときの版より大きい `rev` の品目を「相手が変えた」とみなす。時計は使わない
- **自分が変えたか = 自分の `updatedAt` > 切れた時刻**。どちらも端末のずれを直した時計（`serverNow`・CLOCK-001）。
  以前は切れた時刻だけ端末の `Date.now()` で、端末の時計が進んでいるとオフラインの入力が「変えていない」扱いでサーバーの値に上書きされた
- 版が分からないとき（再読み込みの直後・`rev` を返さない古い Worker・版を持たない古い品目）だけ、相手の変更も `updatedAt` と切れた時刻で比べる
- 送った本人の版は `rev` で返るので、自分の入力を「相手の変更」と取り違えない。`rev` が届く前に切れた入力は、オフラインで同じ品目を
  別の値にしたときだけ競合として人に選ばせる（安全側）


| 状況 | 処理 |
|---|---|
| 両方が変えて値が違う | 競合。ホストは自分の競合キューで選ぶ。ゲストは品目をロックしてホストへ `conflict_notify` |
| 自分だけ変えた（切断後の追加を含む） | 手元を維持 → サーバーへ再送信 |
| 自分は変えていない・サーバーにある | サーバーを適用 |
| 自分は変えていない・サーバーに無い | ルームの操作ログでその品目の最後が「未入力に戻した」で、手元の時刻より新しければ手元からも外す（`_dropRemoved`）。それ以外は残す |

判定は `resolveOfflineItem`（`app/src/composables/syncMerge.ts`。つながり直しの重ね合わせは `syncJoined.ts`）。以前の版のこの表は「切断前からある手元だけの品目は削除」と書いていたが、実装は消さない。

## 在庫の変更の送り直し（SYNC-006）

端末は在庫の変更（`update`・`remove`）を、ルームが受けたと返事するまで端末に残す（`app/src/composables/syncOutbox.ts`・`_sync_outbox_v1:<ルーム>`）。

- 変更に `id` を付けて送る。ルームは `{ type: 'rev', rev, id }` を返し、受けた `id` を300件（`MAX_APPLIED_CHANGES`）覚える。同じ `id` は当てずに返事だけする
- 返事が4秒無ければ送り直す。12秒何も届かなければ、切れた知らせを待たずにつなぎ直す
- 品目ごとに最後の1つだけ持つ（qty は足した後の値）。再読み込みをまたぎ、同じブラウザの別のタブが閉じた分も引き取る。別の棚卸になったら捨てる
- つながり直したとき: `joined.applied` に `id` があれば届いていたのでルームの値に揃える。無ければ、変えたときに見ていた版（`base`）より品目の `rev` が新しいときだけ競合、そうでなければ送る。
  「未入力に戻す」は競合にせず、その間に他の人が数えていればその数を残す
- 届いていない変更がある品目に他の人の値が届いても、手元には当てない（ルームでは自分の方が後に当たる）。3秒以内の同時入力は今までどおり競合
- 速さ: ルームは `id` の付いた変更を2秒に100件（`WS_RATE_MAX_CHANGES`）まで受ける。端末は約2秒に50件までに抑え、残りは続けて送る
- 古い Worker（`joined` に `applied` が無い）には `id` を付けず、約2秒に12件で1回だけ送る。圏外で直した分・続けて送った分は守れるが、電波切れに気づく前の入力は守れない
- ゲストの再読み込みも、圏外なら外さずにつなぎ直しを続ける（`resumeGuest`）。断られたときだけ外れる

## 競合の知らせ直し（SYNC-006）

`conflict_notify`・`conflict_lock` はルームに保存されず、相手が居なければ消える。端末の側で、決まるまで送り直す（`syncConflicts.ts`）。

- ゲストは、ホストの答え（その品目の `update`・`remove`）が届くまで品目を止め、8秒ごとに知らせ直す。制限に当たらないよう、約2秒に8件まで・古い順。ホストが再読み込みしてもカードが出直す
- つながり直したとき、品目の `rev` がぶつかった値の版と同じなら知らせ直し、違えばもう決まっているのでルームの値に揃える
- 自分の変更が相手の値より後に当たったと分かれば（`rev` の返事）待つのをやめる。選ぶのは上書きされた側の知らせで足りる
- ホストは知らせ直しを二重に積まない。解決から10秒は同じ品目の知らせを積まない（行き違いで同じカードが出直さないように）。ほかの端末の値で決まったらカードを片付ける
- ホストはカードを抱えている間 `conflict_lock` を4秒ごとに送り直す。20秒来なければ、止めた端末は居ないとみなして外す。つながり直したときも、自分が抱えている分だけにしてから受け直す
- 再読み込みしたゲストは、ルームの値に揃えて待つのをやめる（ルームに届いていない変更は控えから競合に戻る）

## ゲスト参加時の品目リスト同期

- `joined` 受信時: `isCustom` に関わらず**常にホストの config を適用**
- ホストに config がない場合: `_onResetConfig?.()` でデフォルト復帰
- 新セッション（sessionId 変化）: `session_started` に config を同梱 → ゲストに強制適用

## 発注数の同期（orders チャネル・2026-07 追加）

- 発注セッション中の発注数は在庫(`inventory`)とは**別マップ** `orders`（DO storage 単一キー）で同期する。
  エントリ: `{ orderQty, unit, lot, enteredBy, enteredById, updatedAt }`
- `order_update`（orderQty>0）／`order_remove`（取り消し）。DO はサニタイズ後に保存し、
  audit（`order_set`/`order_clear`）を記録して送信者以外へブロードキャストする。
- スナップショット同梱: `joined`（ゲスト参加時）と `session_started`（新規=ホスト送信の
  `session_start.orders` を保存／再開=既存を読み出し）。新規の**棚卸**セッションでは
  `orders` は空にリセットされる。
- クライアントの発注下書きはセッション単位の localStorage キー
  （`order_draft_ord_<sessionId>`）で分離。
- ⚠️ **オフライン時の仕様（現状・要検討）**: 参加/再接続時は DO のスナップショットが正で、
  ローカルのみの発注編集は**破棄**される（在庫の3方向マージ＋再送とは非対称）。
  ホスト再接続時もローカルの発注下書きは DO へ再送されない。
  （2026-07-15 の取り込みレビュー R2-03 の指摘。元の文書は消した）

## auditLog 構造

```js
{
  id:          string,         // `${時刻}-${連番2桁}${乱数10桁}`（REC-002）
  ingredient:  string,
  action:      'new' | 'add' | 'overwrite' | 'remove'
             | 'flag_recount' | 'unflag_recount' | 'order_set' | 'order_clear',
  delta:       number,         // 変化量（remove は負）
  totalQty:    number,
  unit:        string,
  enteredBy:   string,         // 表示名（名前変更時に更新される）
  enteredById: string,         // 人（ログインしたスタッフ）があればその ID、無ければ deviceId（`actorOf`）
  timestamp:   number,         // Unix ms
}
```

最大 5,000件（`MAX_AUDIT_LOG`）。古いものから削除。同じ記録は D1 の `session_audit` にも書く（上の「操作ログ」）。
