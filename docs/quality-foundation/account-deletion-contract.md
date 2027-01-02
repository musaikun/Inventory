---
summary: アカウント削除の App・Worker・D1・DO 境界の契約
status: 現行
covers:
  - worker/src/accountDeletion.ts
reviewed: 2027-01-02
---

# Account deletion contract

役割: W1 Webと将来A1で共用する削除境界の正本
最新照合: 2026-12-10 / `develop@82085e81`（`worker/src/accountDeletion.ts`・`index.js` の削除の流れと Data map を照合。migration 0053 まで）
状態: 実装済み。本番の D1・Worker も 0053 まで（2026-12-08）。canonical URL・実機確認は公開前に再確認

## 目的

Web利用者の自己削除と将来のGoogle Play account deletion要件に対し、in-appと公開Webの両方から同じbackendを使って
店舗accountと関連dataを削除します。論理削除だけで完了とはせず、業務dataを物理削除し、
再利用や復元に使えない最小tombstoneだけを短期間保持します。

## API

`DELETE /auth/account`

Headers:

```http
Authorization: Bearer <current-token>
Content-Type: application/json
```

Body:

```json
{
  "requestId": "UUID generated once by the client",
  "pin": "1234",
  "confirmation": "ABCDEF"
}
```

- `requestId`: 削除画面を開いた時点で1回だけ生成し、再試行でも同じ値を使う。
- `pin`: 今のオーナーの暗証番号（6桁。まだ変えていない店は4桁・D-036）。Bearer tokenだけでは削除しない。
- **削除できるのはオーナーだけ**（D-031）。スタッフのtoken（`auth_tokens.staff_id`あり。管理者を含む）は、
  店舗PINが合っても`403 owner_only`で断り、PIN失敗にも数えない。Appもオーナー以外には削除ボタンを出さない。
- `confirmation`: 認証tokenの店舗codeを大文字のままcase-sensitiveで完全一致させる。

Success / replay:

```json
{
  "ok": true,
  "status": "deleted",
  "requestId": "...",
  "deletedAt": "2026-07-25T00:00:00.000Z",
  "alreadyDeleted": false
}
```

同じ `requestId` の再送は、account token削除後でも7日間は `200` と
`alreadyDeleted: true` を返します。7日経過後はreceiptも削除され、失効tokenでの再送は
`401 reauthentication_failed` になります。

| HTTP | code | UIの扱い |
|---:|---|---|
| 400 | `invalid_request` / `confirmation_mismatch` | 入力を修正 |
| 401 | `reauthentication_failed` | PINまたはsessionを再確認 |
| 403 | `owner_only` | スタッフのtoken。オーナーだけができると伝え、再試行させない |
| 429 | `too_many_attempts` | PIN失敗が15分に5回以上。15分ほど空ける |
| 409 | `deletion_in_progress` | 別requestIdが進行中。新しいIDでは再試行せず、保存済みの元IDを復元する |
| 503 | `deletion_temporarily_unavailable` | dataは完了扱いにせず、同じrequestIdで再試行 |

## Backend処理順

1. UUID形式を確認し、完了receiptがあれば同一requestIdの冪等成功を返す。
2. 有効token、tokenがオーナーのものであること、case-sensitiveな店舗code confirmation、現在PINを照合する。PIN失敗は
   loginと共通の `login_attempts` に記録し、15分5回で429にする。
3. `stores.deletion_pending_at` と `deletion_request_id` を設定する。通常token、store API、
   store参照、room gateを遮断し、0011のtriggerでaccount子dataの新規INSERTも拒否する。
4. Worker内部から `X-Inventory-Internal-Action: account-delete-v1` を付け、棚卸用・発注用の
   2つのDurable Objectをcloseする。互換日を考慮してalarmを消し、storageを `deleteAll()` する。
   同時に非公開R2の`<shopCode>/` prefixを列挙し、品目写真と業務の添付をすべて削除する。店の常時接続（StoreFeedDO）も閉じる
   （`index.ts` の `purgeAccountRooms`・`purgeShopImages`・`closeStoreFeed`）。
5. D1 `batch()` で関連data削除、全token失効、store匿名化、receipt作成を原子的に行う。
6. 日次cronで7日後に匿名tombstoneとreceiptを削除する。

DO/R2削除またはD1 batchが失敗した場合は `503 retryable` とし、成功を返しません。
途中まで消えたDOは同じrequestIdで安全に再削除できます。

## Data map

表を足したら、ここに名前を書き、`worker/src/accountDeletion.ts` で消すか、`worker/test/accountDeletionCoverage.test.js` の `KEEP` に理由を書く（書かないと Worker のテストが落ちる）。

| Data | 処理 |
|---|---|
| `store_configs`, `store_config_items`（品目ごとの行・migration 0046）, `store_inventory`, `store_history` | 物理削除 |
| `sessions`, `inventory_lines` | 物理削除 |
| `import_batch_requests`（過去棚卸取込の要求台帳・migration 0015） | 物理削除。取込の再送判定に使う指紋と対象sessionIdを持つため業務dataとして扱う |
| `session_completions`（棚卸完了のclaim・migration 0016） | 物理削除。確定済み完了の指紋・件数・合計・棚卸日を持つため業務dataとして扱う |
| `session_audit`（操作履歴・migration 0017） | 物理削除。誰がいつ何を変更したかを持つ業務dataとして扱う |
| `session_reopens`（完了した棚卸を再開したときの控え・migration 0039） | 物理削除 |
| `change_log`（変更の記録・migration 0042・D-054）、`ledger_seals`（記録の封・migration 0047・D-063） | 物理削除。追記だけの表だが、trigger は削除中の店だけ消すのを許す。全店共通の `ledger_cursor` は店の情報を持たないので残す |
| `client_errors`（エラーの記録・migration 0043・D-057） | この店で起きた行を物理削除 |
| `discarded_sessions`（24時間復元用下書き・migration 0018） | 物理削除。破棄した棚卸・発注の数量、変更履歴、稼働時間等を復元できるため業務dataとして扱う |
| `personal_tasks`（自分だけの業務・メモ・サブタスクと実施日） | 店舗削除時に全件、スタッフ削除時は本人の分を物理削除 |
| `task_reminders`（業務のリマインド・migration 0070） | 店舗削除時に全件、スタッフ削除時は本人の分を物理削除。知らせたら行を消す |
| `group_tasks`, `group_rules`（全員完了と、その繰り返しの決まり・migration 0061・0069。メモ・サブタスクは 0073） | 店舗削除時に全件削除。氏名は保存せず、退職後も対象人数と実施記録を維持 |
| `notices`, `notice_reads`（店のお知らせと読んだ印・migration 0065） | 物理削除。出した人の名前と、読んだ人の ID を持つ |
| `tasks`, `task_notes`, `task_templates`, `task_reassign`（やること・経過・ひな形・担当変更の確認待ち） | 物理削除。担当者名・作った人・完了した人・備考を持つ |
| `checklists`, `checklist_runs`（ルーティン・migration 0030） | 物理削除。✓を付けた人を持つ |
| `store_closed`（店の休業日・migration 0068） | 物理削除 |
| ~~`handoffs`~~・~~`item_par_levels`~~ | 対象外。migration 0049（2026-12-05）で table ごと消した（申し送りはやめた機能、適正在庫は一度も使っていなかった） |
| `staff`, `staff_invites`, `staff_login_attempts`（スタッフ・migration 0022） | 物理削除。スタッフの名前・役割・PIN hash・招待tokenを持つ |
| `work_sessions`（アプリを開いていた記録・migration 0025） | 物理削除。誰がいつどれくらい開いていたかを持つ |
| `orders`, `order_lines` | 物理削除 |
| `movements`, `movement_lines` | 物理削除 |
| `push_subscriptions`, `push_sent`（通知設定・送った通知の印・migration 0021/0026） | 物理削除し、以後のPush送信を停止 |
| `auth_tokens`, `login_attempts` | 物理削除、全token失効 |
| `ai_keys`（AI 用の鍵・migration 0054・[MCP の入口](../mcp-server.md)） | 物理削除。鍵の名前・ハッシュ・選んだ道具を持つ。削除中の店の鍵は通さない |
| `oauth_tokens`・`oauth_requests`（AI の「許可する」・migration 0054） | 物理削除。渡したトークンのハッシュと、許可を待つ要求・code のハッシュ。店に結び付く前の要求は10分で切れる |
| `oauth_clients`（AI のアプリの登録・migration 0054） | 残す。アプリの名前と戻り先だけで店のデータを持たない。最後に使ってから30日で日次に消す |
| `stores` | 店名・PIN hash・plan・active roomを消去したtombstoneを7日保持後に物理削除 |
| `account_deletion_receipts`（削除の受付の控え・migration 0011） | account識別子を持たないrequestIdと完了時刻だけを7日保持（`cleanupExpiredAccountDeletionRecords`） |
| stock/order Durable Objects | 接続を閉じ、全storageを削除 |
| StoreFeedDO（店の常時接続） | 接続を閉じる（「変わった」の知らせだけで、業務dataを持たない） |
| R2 `IMAGES` | 店舗prefixの品目写真（thumb/full）と task-files/ 配下の業務添付をすべて物理削除。R2削除失敗時はaccount削除を成功扱いにしない |
| PostHog | shopCode/emailをidentifyしていない。端末identity resetと保持方針は `PLAY-003` / `PRIV-001` |
| localStorage（業務data、端末ID・端末名、天気位置/cache）/ PushSubscription | 削除成功後にclientで消去 |
| Cache API / Service Worker | app shell・font・PDF cMapの公開静的assetだけを保持し、account/API dataは保存しない。account削除時のcache削除・SW解除は不要 |
| D1 Time Travel / provider backup | providerの回復期間満了まで残り得る。通常復元へ使用せずprivacy policyへ明記 |
| `ip_attempts` / platform log | account keyを持たないsecurity record。保持期間とData Safetyは `PLAY-003` / `OPS-001` で確定 |

## UI integration

- 設定内に見つけやすい「アカウント削除」を置く。
- 店舗名、店舗code、削除対象、復元不能であることを表示する。
- PINと店舗code再入力の後に最終確認する。
- `requestId` は再試行で変えない。
- `200 deleted` を受けてから、Push購読解除、account data/local cache、PostHog local identityを消去する。
- `503` やnetwork errorではlocal tokenを先に消さず、同じrequestIdの再試行手段を残す。
- `409` は別requestId競合のため、新しいrequestIdを再送し続けない。端末に保存した元IDを使う。
- 公開Web導線はアプリ再installを要求せず、login後に同じAPIを使えるようにする。

## Release evidence

- 正常、誤PIN、429、confirmation不一致、別店舗、別requestId競合、同一requestId再送、
  DO失敗、D1失敗、cleanupを自動testする。
- 削除testは`import_batch_requests` / `session_completions` / `session_audit` / `discarded_sessions` /
  `tasks` / `task_notes` / `checklists` / `checklist_runs` / `staff`系 / `work_sessions` / `push_sent`を含む全業務tableへ
  **対象店舗と別店舗の行を実際にseed**し、対象店舗だけが消えること・別店舗が残ることを固定する
  （`worker/src/accountDeletion.test.js`）。batch途中失敗ではこれらを含めて全体がrollbackする。
- migration適用、Worker test、App integration、公開Web URLをrelease前に記録する。
- deployとmigration適用はUser承認後に行う。
