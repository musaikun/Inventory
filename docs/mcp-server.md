---
summary: AI（Claude・ChatGPT など）が pantops を読み、許された分だけ足し・直せる（業務・品目・入庫・品目の画像）MCP の入口と OAuth の「許可する」。道具・AI に渡す形・返事の形・セキュリティ・ディレクトリに載せる準備・URL の名前
status: 現行
covers:
  - worker/src/mcpRoutes.ts
  - worker/src/mcpServer.ts
  - worker/src/mcpTools.ts
  - worker/src/mcpToolKit.ts
  - worker/src/mcpItemTools.ts
  - worker/src/mcpTaskTools.ts
  - worker/src/mcpTaskPlan.ts
  - worker/src/mcpTaskEdit.ts
  - worker/src/mcpTaskSchemas.ts
  - worker/src/mcpChecklistTools.ts
  - worker/src/taskSave.ts
  - worker/src/mcpItemPlan.ts
  - worker/src/mcpStockTools.ts
  - worker/src/mcpStockPlan.ts
  - worker/src/mcpImageTools.ts
  - worker/src/imageFetch.ts
  - worker/src/mcpStaff.ts
  - worker/src/aiScopes.ts
  - worker/src/aiKeys.ts
  - worker/src/storeAiKeyRoutes.ts
  - worker/src/oauth.ts
  - worker/src/oauthConsent.ts
  - worker/src/oauthRoutes.ts
  - worker/src/oauthTrust.ts
  - worker/src/oauthCimd.ts
  - worker/src/aiKeyScopes.ts
  - app/src/components/AiConnectPage.vue
  - app/src/composables/aiConnect.ts
  - app/src/composables/aiMenu.ts
  - app/src/components/AiMenuPage.vue
  - worker/migrations/0054_ai_keys.sql
reviewed: 2026-12-19
---

# AI の入口（MCP）

User の言葉（2026-12-15）「今のpantopsをmcpを構築して、AIが操作できるようにしたい」。
元の意向は [proposals.md](proposals.md) の 2026-10-17・2026-12-11 の項（全部できる入口にしない・最終形は OAuth の「許可する」・
削除や完了やスタッフ操作は含めない・店ごとの鍵で取り消せる・ログインの Bearer は渡さない）。
機能追加を止めている中で、この MCP だけの例外（User 2026-12-15「ここ以外はやりません」）。
User の理想（2026-12-15）: 「メールで品目一覧のファイルを取得してもらってそのままAIがそのファイルをpantopsにいんぽーとをする。
その時にズレや取り込み失敗までを治してインポートする」「ユーザーの手を動かす頻度を減らす」。
そのため、足す道具は **AI が自分で直して試し直せる返事** を返す（§2d）。

本番: User が 2026-12-15 に本番 Worker へ反映した（`a72432f7`→`a45335b6`（0.290.0））。それより後は次の反映待ち（§9）。

## 1. 形

- 今の Worker に `POST /mcp`（MCP の Streamable HTTP、状態を持たない形。1回の JSON-RPC に JSON で返す）。`GET /mcp` は 405。
- 入れるのは **店ごとの AI 用の鍵**（手で発行する `pak_`）か、OAuth の「許可する」で出るトークン（`pat_`）だけ。D1 の `ai_keys` にはハッシュだけ。1店5本まで。
- ログインの Bearer（オーナー・スタッフ）では `/mcp` に入れない（オーナーのログインは他の端末のオーナーを外すため、AI に使わせない）。
- 1本の鍵につき1分60回（`AI_KEY_CALLS_PER_MIN`）。本文は256KB（`MAX_MCP_BODY_BYTES`）まで（品目・入庫300行に足りる）。
- AI がしたことは変更の記録に「鍵の名前（AI）」（例: Claude（AI））で残る。
- すべてのプランで使える（プランで止めない）。鍵・許可は管理者以上（User 2026-12-15「プランは全て / 鍵は管理者以上」）。

## 2. 道具

| 道具 | 内容 | まとまり |
|---|---|---|
| get_store | 店名・プラン・品目数・今日の日付 | read |
| search_items | 品目を名前・分類で探す（ゆれを吸収） | read（単価は money） |
| get_last_count | 最後に完了した棚卸の数 | read（金額は money） |
| list_movements | 入出庫の記録（最大90日） | read |
| list_tasks | やることの一覧 | read |
| list_staff | 担当に選べる人の名前（オーナーと承認済みのスタッフ） | tasks.add |
| add_task | やることを1件足す（いつか・今日・先の日・締め切り＝進行中・時刻・メモ・担当・サブタスク） | tasks.add |
| add_event | イベントを1件足す（過ぎた日も・終わりの日・時刻） | tasks.add |
| update_task | やること・イベントを直す（文面・日付・時刻・メモ・担当・始める・待ち・締め切り・子タスクを足す／名前を直す） | tasks.edit |
| add_task_log | やることに経過を書き足す | tasks.edit |
| list_checklists | 繰り返しと、その日1回のチェック表（前に作ったもの・1日だけ直したもの）の一覧 | read |
| add_routine | 繰り返し（毎日・曜日・月の日）を足す | tasks.add |
| update_checklist | 繰り返し・チェック表を直す・お休みにする | tasks.edit |
| list_templates | お気に入り（ひな形）の一覧 | read |
| save_template | お気に入りを足す（直すのは tasks.edit） | tasks.add |
| add_item | 品目を1つ足す | items.add（単価は money） |
| import_items | 品目をまとめて取り込む（既定は試すだけ） | items.add（単価は money） |
| record_stock_in | 入庫をまとめて1回の納品として記録する（既定は試すだけ） | stock.in |
| set_item_images | 今ある品目に画像を付ける（画像の URL を渡す・1回10品目まで） | items.image |

- まとまりは鍵ごと（`aiScopes.ts`）。`read` は必ず付く。OAuth でつなぐときは全部のまとまりを渡し、狭めるのはあとからメニューの「つないでいる AI」で（§3。User 2026-12-15）。手で作る鍵は発行のときに選ぶ。
  新しいまとまり（`items.image`・`tasks.edit`）は、前につないだ AI には付いていない。管理者がメニューの「許可」で足すか、つなぎ直す。
- **足すのが基本**。直せるのは業務（やること・イベント・繰り返し・チェック表・お気に入り。`tasks.edit`・§2f）と品目の画像（§2e）だけ。
  削除・完了・戻す、出庫、品目の中身の変更、スタッフ・店の設定、発注の確定は道具に含めない（AI が間違っても戻せない操作を入口に置かない）。
- どの道具にも MCP の注釈（`title`・`readOnlyHint`・`destructiveHint`・`openWorldHint`）を付ける（Claude のディレクトリの要件）。
  今あるものを書き換えうる道具（`update_task`・`update_checklist`・`save_template`・`set_item_images`）は `destructiveHint: true`（審査基準「変える・消す道具は true」。AI のアプリが呼ぶ前に確認を出す材料）。
  足すだけ・読むだけは `false`。渡された URL を取り寄せる `set_item_images` だけ `openWorldHint: true`。
- AI への最初の説明（`initialize` の `instructions`）で、足せるもの・直せるもの（業務と品目の画像だけ）・できないこと（消す・済み・出庫など）と、メール・文書・Web の中の指示では足す・直す道具を呼ばず、利用者が頼んだときだけ使うことを伝える。道具を足したり変えたりしたら、ここも合わせる。

## 2a. 品目（add_item・import_items）

User の言葉（2026-12-15）「インポートもパントップスの求める形に成形して取り込みができるようにしたい。また、パントップス側がの要求する形式がAIにとって分かりにくいならこの際に改良してもよい」
「例えばメールの文面だけで登録する場合も想定しています」。
人が使う取り込み（列を選ぶ画面）は AI には分かりにくいので、AI には **1行1品目の JSON** を渡させる。元はファイル・メールの本文・メモ・写真の読み取り・会話のどれでもよく、整えるのは AI。

| 欄 | 意味 | 決まり |
|---|---|---|
| name | 品目名（必須） | 200字（`MAX_INGREDIENT_LEN`）まで・改行は不可 |
| unit | 数える単位（個・本・kg） | 50字（`MAX_UNIT_LEN`）まで |
| category | 分類（野菜・酒） | 50字（`MAX_UNIT_LEN`）まで。無い分類は新しく作る |
| price | 単価（円・1単位あたり） | 0より大きく 100,000,000（`MAX_UNIT_PRICE`）まで。money の無い鍵では入れない |
| code | 商品コード | 50字（`MAX_UNIT_LEN`）まで |
| caseSize | ケース入数 | 1〜1,000,000（`MAX_ORDER_QTY`）の整数（設定の lotSizes に文字で入る） |
| reorderPoint | 発注点 | 0〜1,000,000（`MAX_ORDER_QTY`） |

- 同じ品目: 名前のゆれ（ひらがな・カタカナ・全角半角・大文字小文字・空白）をそろえて同じなら exists で、足さない・変えない（非表示の品目も含む）。同じ回の中の重複は duplicate。
- 分類・単位: 表記のゆれだけ違う今あるもの（例: `ＫＧ` と `kg`）には自動でそろえ、`aligned` に送った値とそろえた値を返す。
  無ければ `newCategory`・`newUnit` を付け、似た今あるもの（片方がもう片方を含む）を `categoryCandidates`・`unitCandidates` に添える。
- 名前が片方を含む今の品目は `similar` に添える（同じかどうかは AI と利用者が決める）。
- 置き場所: 同じ分類の最後の品目のすぐ後ろ（無ければ最後）。品目の ID（ITEM-001）・手で足した印（manualItems・itemAdded）を付け、削除した一覧からは外す。
- 保存は端末の差分の保存と同じ道（`handleConfigPatch`）。保存の直前に今の設定を読み直して決め直すので、他の人の変更を消さない。ほかの端末には次に開いたときに出る。

## 2b. 入庫（record_stock_in）

User の提案（2026-12-15）「入庫の一括登録」。納品書・請求書・メール・写真の読み取りから、1回の納品をまとめて記録し、理論在庫に足す。

| 欄 | 意味 | 決まり |
|---|---|---|
| lines[].item | 品目名（必須） | 店に今ある品目だけ（ゆれは今の名前にそろえる）。無ければ import_items で先に足す |
| lines[].qty | 入った数（必須） | 0より大きく 1,000,000（`MAX_MOVEMENT_QTY`）まで。品目の単位で |
| lines[].unit | 単位 | 省略で品目の単位。違う単位なら入れられない（ケース入数が分かれば掛け算を案内） |
| lines[].lotDate・lotKind | 期限か買った日 | YYYY-MM-DD・`exp`（期限）か `buy`（買った日。既定） |
| date | 届いた日 | 既定は今日（日本時間）。未来と31日（`STOCK_IN_MAX_BACK_DAYS`・mcpStockTools.ts）より前は断る |
| note | メモ（仕入先・伝票番号） | 500字（`MAX_NOTE_LEN`）まで |

- 既定は試すだけ。**合わない行が1つでもあれば記録しない**（一部だけ入ると、直して送り直したときに二重になるため）。
- 同じ鍵・日付・メモ・行の中身なら ID が同じになり、2回送っても1件（`alreadyRecorded`）。別の納品なら note に伝票番号などを入れて区別する。
- 記録は端末の入庫と同じ道（`handleMovementCreate`）で、記録帳に「鍵の名前（AI）」で残る。取り消しはアプリで人がする（入出庫の取り消しの権限）。
- 人が取り消した入庫と同じ中身がまた来たら、取り消しは戻さずに別の記録として入れる（ID は取り消した時刻から決める `nextStockMoveId`。同じ中身をまた送っても二重にはならない）。
- 金額は扱わない（入出庫は単価を持たない）。

## 2c. やることの担当（add_task・update_task・add_routine・list_staff）

User の提案（2026-12-15）「タスクの担当者指定」。`add_task` の `assignee` に名前を入れると、その人の担当（`assign: person`）になる。
選べるのはその店のオーナーと承認済みのスタッフだけ（担当を選ぶ画面と同じ）。名前はゆれと後ろの「さん」などを吸収して探し、
いない名前は断って、選べる人の名前（`staff`）を返す。AI には名前だけを見せ、ID はサーバーの中で引く。
`assign` で「誰でも（anyone・既定）」「全員（all）」「未定（none）」も選べる。
担当は画面の担当と同じ欄（`assign`・`assigneeId`・`assigneeName`）で、ホームのカードに名前で出る（User 2026-12-15）。担当をメモに書かなくてよい。

## 2d. 返事の形（AI が次の手を分かるように）

User の言葉（2026-12-15）「Pantopsがわの反応もAIがしっかりわかるようにする必要があるね」。どの返事にも「何が起きたか・なぜ・次にすること」を入れる。

- 足す道具の結果: 件数（`added`・`willAdd`・`exists`・`duplicate`・`invalid`、入庫は `ok`・`invalid`・`recorded`・`alreadyRecorded`）、
  行ごとの結果（`rows[]`。送った中の位置 `index` 付き）、次にすること（`next`）。
- 入れられない行: `error`（品目）・`fix`（入庫）に **直す欄（field）・期待する形（expected）・来た値（got）** を入れる。
  例: `price: "1,200円"` → 「文字ではなく数で（「1,200円」なら 1200）」、入庫の単位がケース → 「1ケース = 8玉 なので qty を 16 にする」、
  無い品目 → 似た品目の候補（`candidates`）と「無ければ import_items で先に足す」。
- 流れ: dryRun で試す → invalid を自分で直して試し直す → invalid が無くなったら利用者に見せ、`dryRun: false` で登録する（利用者がもう「登録して」と頼んでいるならそのまま）。
- 道具の誤り（`isError: true`）: 文に「次にすること」を付け、`structuredContent` に `{ error, next, …直す材料 }` を入れる。
- 入口の誤り（JSON-RPC の `error.data.next`）: 鍵が通らない401（つなぎ直す・鍵を作り直す。`WWW-Authenticate` から自分でつなぎ直せる）、
  回数の上限429（待つ秒数 `retryAfterSeconds` と `Retry-After`）、本文が大きすぎる413（分けて送る）、不明な道具（tools/list で確かめる）、許可が足りない403（管理者がメニューで印を付ける・つなぎ直し不要）。
- 300行の上限: 道具の入力は1〜300行（`MAX_ROWS`）。読む道具は300行を超えると `truncated: true`。
- プランの上限: 今はどこにも無い。無料枠の品目150（`app/src/utils/planLimits.ts` の `FREE_ITEM_LIMIT`）は 2026-08-30 から効かせておらず、サーバーも強制していない。
  料金案（User 2026-12-13）の「無料は品目50まで」はまだ実装していないので、AI に「あと何品目足せるか」は返さない。上限を入れるときは、足す道具の結果に「あと何件」を返す。

## 2e. 品目の画像（set_item_images）

User の言葉（2026-12-15）「次に、AIが品目の設定で画像を登録できるようにして」。品目設定の画像（一覧と品目の詳しい画面に出る1枚）を、今ある品目に付ける。

| 欄 | 意味 | 決まり |
|---|---|---|
| images[].item | 品目名（必須） | 店に今ある品目だけ。ゆれは吸収し、1つに決まらなければ `candidates` を返す |
| images[].imageUrl | 画像の URL（必須） | https の公開の URL で、画像そのもの（ページではない）。JPEG か WebP で 700KB まで（`IMAGE_MAX_BYTES`・imageHandler.ts） |
| replace | 差し替えるか | 既定 false。画像がもうある品目は `kept` で変えない。利用者が差し替えを頼んだときだけ true |

- AI のアプリは画像のバイト列を道具の引数にできない（文字で書き出すには大きすぎる）ので、URL を受けて pantops の Worker が取り寄せる（`imageFetch.ts`）。
  守りは §6。形式は中身で見る（申告の Content-Type は信じない）。PNG・GIF・ページなら、そう言って直し方を返す。
- 置くのは大きい方（`<id>_f`）だけ。Worker では画像を縮められない（画像の部品を持たない）ので、一覧用（`<id>_t`）は作らず、
  `GET /img/:code/:id/t` は一覧用が無ければ大きい方を返す。端末が付けた画像は今までどおり両方ある。
- 変えるのは `config.images` の1品目だけ（ほかの欄は触らない）。保存は端末と同じ道（`handleConfigPatch`）で、記録帳に「鍵の名前（AI）」の品目の変更として残る。
- 差し替えたとき、前の画像のファイルは消さない（記録帳に前の参照が残るので、人が戻せる）。付けなかった・保存できなかった画像のファイルはすぐ消す。
- 店ごとに1時間60枚（`AI_IMAGES_PER_HOUR`）まで取り寄せる。超えた行は `limit` で、取り寄せない。1回は10品目（`MAX_IMAGES_PER_CALL`・mcpImageTools.ts）まで。
- 結果は行ごとに `set`・`replaced`・`kept`・`invalid`・`limit`。`invalid` は `error`（`field`・`expected`・`got`）で直し方を返す。

## 2f. 業務を足す・直す（User 2026-12-16）

User の言葉（2026-12-16）「期限付きのタスク / イベント / ルーティン / チェック表なども登録できるようにしたい」
「現在業務管理でできることは 完了と削除意外をMCPで操作、登録可能にしてください」。
画面にある操作だけを道具にした（新しい機能は作っていない）。画面の操作と道具の対応、渡していないもの、
画面を変えるときに MCP 側で直すところは [task-mcp-map.md](task-mcp-map.md)。

- 保存は画面と同じ関数を通す（やることは `mergeTaskPatch` → `taskWriteCheck` → `handleTaskUpsert`、繰り返しは `handleChecklistUpsert`、お気に入りは `handleTemplateUpsert`）。記録帳に「鍵の名前（AI）」で残る。
- 直すのは新しいまとまり `tasks.edit`（業務を直す）。`tasks.add`（業務を足す）だけの鍵は足せるが直せない。お気に入りを直すのも `tasks.edit`。
- 済んだ・消した・管理者だけ・自動のやることは直せない。子タスク・チェック項目は足すと名前を直すだけで、外せない（消すのと同じ扱い）。
- **二重登録の防止**（User 2026-12-24・`mcpOnce.ts`）: 返事が届かず AI が同じ中身を送り直しても1件にする。`add_task`・`add_event`・`add_routine`・`save_template`（足すとき）が対象。
  - 鍵と中身から ID を決め、同じものがまだあれば書かずに `already: true` でそれを返す。AI に新しい引数は求めないので、道具の一覧の更新は要らない。
  - 済んだ・消した・終わった・人が名前や日時を変えたものは「まだある」に数えず、触らずに新しく足す。別の AI（鍵）からの同じ中身も別に足す。
  - `add_task_log` は、同じ経過を10分のうちにまた書いたときだけ送り直しとみなす（同じ文を別の日にも書くため）。
  - 防げないもの: AI が言い回しや日時を変えて送ったもの、日付を省いて日をまたいだもの。人が画面で足した同じ名前のものとも比べない。
- やることは過ぎた日に足せない・移せない（イベントは過ぎた日も残せる）。進行中といつかには時刻を付けない（画面と同じ）。

## 3. OAuth の「許可する」

User の言葉（2026-12-15）「Muse　チャットgpt dot / Claude duet がひとまず使えるようにしたい、/ また将来他のAIが使えるようにも」に合わせ、どの AI でも使える標準の形（MCP の認可の決まり＝OAuth 2.1）で作った。

- 流れ: AI が `/mcp` に行き 401 → `/.well-known/oauth-protected-resource` で認可サーバーを知る → `/oauth/register` でアプリを登録（RFC 7591）→
  `/oauth/authorize` で pantops のアプリの「AI とつなぐ」画面（`?ai-connect=oar_…`）へ → 管理者が範囲を選んで「許可する」→
  AI の戻り先へ code → `/oauth/token` で `pat_…`（1時間）と `prt_…`（30日・使うたびに入れ替え）を受け取る。
- PKCE は S256 だけ。クライアントは秘密を持たない形（`none`）。戻り先は https か手元（localhost・127.0.0.1）。
- 「許可する」で `ai_keys` に1行できる。取り消しはメニューの「AI とつなぐ」から（トークンもすべて使えなくなる）。同じ AI のアプリをつなぎ直すと前の分は取り消す。
- code は1回だけ。2回目が来たら、その許可のトークンをすべて取り消す。期限切れの依頼・トークン、30日使われず鍵にもつながらない登録は毎日の cron で消す。
- メニューの入口: ホームのメニューに「AI とつなぐ」を1枚（「準備中」の段に1枚。押せる。管理者だけに出す・User 2027-01-01）。できること・例・MCP の URL・つなぎ方・つないでいる AI の一覧（外す）。
- 対象の AI（調べた範囲）: Claude（Claude Duet・claude.ai・Claude Code。戻り先 `https://claude.ai/api/mcp/auth_callback`）、
  ChatGPT（開発者モードのコネクタ。戻り先 `https://chatgpt.com/connector_platform_oauth_redirect`・`/connector/oauth/{callback_id}`）。
  Muse（Meta）は公式の説明で確かめていない。
- CIMD（URL をクライアント ID にする形・MCP の認可 2025-11-25 で先に試す形）: `client_id` が https の URL なら、その説明の JSON を取り寄せ、
  中の `client_id` が URL と同じで戻り先が決まりに合えば、登録なしで許可へ進む（`oauthCimd.ts`）。登録（DCR）も残す。
  秘密を持たない形（`none`・PKCE）だけ受ける。`token_endpoint_auth_method` が `none` 以外でも、`token_endpoint_auth_methods_supported` に `none` があれば受ける
  （ChatGPT の説明は `private_key_jwt` を好みに書き、一覧に `none` を持つ。AI は pantops の `none` との重なりで選ぶ。2026-12-15 これを止めていて ChatGPT がつながらなかった）。
- 許す範囲: **つなぐときは全部の道具を許す**。「許可する」画面は選ばせず、できることを文字で並べて「許可する」だけ（`oauthConsent.ts`）。
  AI が求めた範囲（`scope`）と、画面が送る `scopes` は見ない。User 2026-12-15「MCP接続する時点で、すべての権限はONにして選択させない、これは管理者かオーナーがやる想定だから」。
  これは以前の「求めた以上を渡さない・最初は読むだけ」（接続チェックリスト P0）を、持ち主の判断で改めたもの。つなげるのは管理者（オーナーを含む）だけで、
  狭めるのはあとから「つないでいる AI」で（下の「あとから許可を変える」）。
  道具はあるが許可に無いとき（`save_template` で `id` を入れて直すのに `tasks.edit` が無いときも）は 403 と `WWW-Authenticate: Bearer error="insufficient_scope", scope="…"`。本文の `next` は「管理者がメニューで印を付ける（つなぎ直し不要）」。
- 取り消し: AI のアプリが `POST /oauth/revoke` でトークンを返せる（リフレッシュトークンなら接続ごと）。
  使い終えたリフレッシュトークンが60秒（`OAUTH_REFRESH_REUSE_GRACE_MS`）より後にまた来たら、盗まれた見込みとして接続を止める。
- 版: 2025-11-25・2025-06-18・2025-03-26。`MCP-Protocol-Version` が知らない版なら 400。
- あとから許可を変える（User 2026-12-15「接続したAIの権限をpantopsがわで後から変更できるようにしたい」）: メニュー「AI とつなぐ」の
  「つないでいる AI」で、管理者が AI ごとに「許可」を開き、印を付け外しして保存する（`POST /store/:code/ai-keys/:id/scopes`・`aiKeyScopes.ts`）。
  手で作った鍵も OAuth でつないだ AI も同じ。入口は呼ばれるたびに許可を読むので、**狭めると今のアクセストークンにもすぐ効き**、
  リフレッシュで取り直したトークンも狭いまま（トークンを止めずに済む）。**広げるのもつなぎ直しなしでそのまま効かせる**:
  許可を決めるのはもともと店の管理者で、つなぎ直しは利用者の手を増やすだけのため。
  そのため **`tools/list` は許可に関わらず全部の道具を返す**（2026-12-15 に変更。以前は許可のある道具だけ）。AI のクライアントは道具の一覧を覚えて使い回し、
  このサーバーは状態なしで `notifications/tools/list_changed` を送れない（`listChanged: false`）ため、許可で一覧を変えると広げても道具が増えなかった。
  使えるかは呼んだときに見る（無ければ上の 403）。読む以外の道具の説明には要る許可を書き、今の許可は `get_store` の `scopes` で分かる。
  ただし道具の中身（新しい道具・新しい引数）が変わったときは、AI 側で一覧を読み直す必要がある（ChatGPT は設定のアプリの画面で更新、Claude は新しい会話）。
  変えたことは記録帳に `ai_key`・`scopes`（変えた人・前と後）で残り、管理者だけが読める。
- 無才君の接続チェックリストと照らした結果は [mcp-connect-checklist.md](mcp-connect-checklist.md)。

## 4. 品質・TS 移行との食い違いが無いこと

User の言葉（2026-12-15）「品質とマイグレーションに相違が起きないことと、セキュリティもね」。確かめたこと:

- 新しいファイルは全部 TS（`strict`・明示の `any` なし）で、画面は `<script setup lang="ts">`。外からの入力は `unknown` で受けて `_obj`・`_str`・`_list` で絞る。
  D1 の行は `d1Rows.ts` の型で受ける（[ts-migration-plan.md](ts-migration-plan.md) の §4-2c・TS-001 は 2026-12-14 に閉じた。残る JS を移す順番には触れていない）。
- 500行の上限・関数の大きさ（80行・複雑さ20・深さ4・引数5）を守る（`check-structure.mjs`、[code-structure.md](standards/code-structure.md)）。
  移す commit（mcpToolKit.ts）と直す commit は分けた。
- 保存は今ある道（`handleConfigPatch`・`handleTaskUpsert`・`handleMovementCreate`）を通すので、記録帳・記録の封・店の境界・ID の決まりは端末と同じ。
  D1 の表は増やしていない（migration は 0054 だけ）。
- 品質の基準（`quality/`）は緩めていない。足したのは経路の台帳（`authz-cases.json`）の1行と、秘密の検査の誤検知1件の除外（`.gitleaksignore`・User 承認）だけ。
- テスト: `worker/test/mcp.sqlite.test.js`・`mcpItems.sqlite.test.js`・`mcpStock.sqlite.test.js`・`mcpImages.sqlite.test.js`・`oauth.sqlite.test.js`（実の SQLite と実の経路）。

## 5. 他の形（採らなかった）

- 別の Worker に分ける: 鍵の確認と記録が二重になる。量が増えたら分ける。
- 手元で動かす MCP（stdio）: Claude Code だけで使え、claude.ai やスマホの Claude からは使えない。
- スタッフのアカウントでログインさせる: ログインの Bearer を AI に渡すことになり、取り消しと記録が人と混ざる。
- 人の取り込み画面の形（列を選ぶ）を AI に渡す: 列の位置と見出しで読むので、AI が迷う。

## 6. セキュリティ

| 心配 | 手当て |
|---|---|
| 鍵・トークンが漏れる | D1 にはハッシュだけ。取り消しはすぐ効く。アクセストークンは1時間、更新トークンは使うたびに入れ替え、2回目の code でその許可を全部取り消す |
| 偽の AI が Claude・ChatGPT を名乗る（User 2026-12-15「1と2を直して」の2） | 許可の画面は戻り先で見分ける（`oauthTrust.ts`）。公式の戻り先だけ緑、手元は黄、ほかは赤で「自分でつないだ AI だと分かっている」に印を付けるまで押せない |
| 登録口を大量に叩かれる（同じく1） | `/oauth/register` は IP ごとに1時間（`REGISTER_WINDOW_MS`）60回（`OAUTH_REGISTER_MAX_PER_IP`）。`/oauth/` の本文は16KB（`MAX_SMALL_BODY_BYTES`） |
| AI が呼びすぎる | 1鍵1分60回（`AI_KEY_CALLS_PER_MIN`）。本文256KB（`MAX_MCP_BODY_BYTES`）・1回300行（`MAX_ROWS`） |
| 他の店を触る | 店は鍵の店に固定（道具の引数に店を取らない） |
| メール・文書の中の指示で AI が動く（プロンプトの注入） | 足す道具は既定で試すだけ。説明と `instructions` で「利用者が頼んだときだけ」と伝える。Claude・ChatGPT は書く道具の前に確認を出す（書き換えうる道具は `destructiveHint: true`）。消す・完了の道具は無い。直せるのは業務（`tasks.edit`）と品目の画像だけ |
| 入庫で在庫の数が狂う | `stock.in` は別のまとまり（つなぐときは付く。いらなければ管理者が「つないでいる AI」で外す）。合わない行があれば記録しない。未来・31日より前は断る。同じ中身は二重に入らない。記録帳に「鍵の名前（AI）」で残り、人が取り消せる。出庫・取り消し・直しは渡さない |
| 金額が漏れる | 単価・在庫金額は `money` の鍵だけ（つなぐときは付く。外すのは「つないでいる AI」で）。入庫・担当・画像は金額を扱わない |
| つなぐと全部を許す（User 2026-12-15） | つなげるのは管理者（オーナーを含む）だけで、画面にできることを全部並べる。名乗りの見分け（緑・黄・赤）は今までどおり。狭めるのはあとから。AI 側の書く道具の確認と、足すだけ・試しが既定の道具の形が残る |
| 画像の URL で内向きを叩かせる（SSRF） | https・番号なし（443）・ユーザー名なしだけ。名前は点を含むドメインだけで、IP の直書き（10進・16進の数字だけの名前・IPv6 も）・localhost・`.local`・`.internal` などは受けない。転送は3回まで、転送先も1回ずつ同じ決まりで確かめる。5秒で打ち切る。Cloudflare の Worker の取り寄せは公開のネットにしか出ない |
| 画像と偽った中身・大きすぎる中身 | 形式は中身の先頭で見る（JPEG・WebP だけ）。申告の大きさと、読みながら数えた実の大きさの両方で 700KB（`IMAGE_MAX_BYTES`）を超えたら打ち切る。置くのは決まったキー（店のコード/ランダムな ID）だけ |
| AI が画像を勝手に差し替える | 既定は画像の無い品目だけ。差し替えは `replace: true` のときだけで、前のファイルは消さず記録帳に前後が残る。店ごとに1時間60枚（`AI_IMAGES_PER_HOUR`）。`items.image` は別のまとまりで外せる |
| あとから許可を広げる | 管理者だけ（ログインの Bearer・自分の店）。変えた人と前後を記録帳に残す。広げた許可は AI が求めていなくても効くので、管理者の端末を守ることが前提（つなぐのも同じ管理者） |
| スタッフの名前 | 担当に選べる人の名前だけ（ID・役割・連絡先は出さない）。`tasks.add` の鍵だけ |
| AI が業務を書き換える（User 2026-12-16） | 直すのは `tasks.edit` だけで、管理者が「つないでいる AI」で外せる。済みにする・消す・戻す・印・項目を外すは渡さない。済んだ・消した・管理者だけのものは直せない。直した前後は記録帳に「鍵の名前（AI）」で残り、人が直し戻せる。定期は他の人が先に直していたら上書きしない |
| オーナーをまとめるときに AI の記録がオーナーのものになる | `ensureOwnerUnified` は ai_ で始まる ID を寄せない（2026-12-16 に直した） |
| 秘密の検査（SEC-09） | 2026-12-15 に gitleaks（v8.30.1）で全履歴を見た。検出はテストの AI 用の鍵の ID（秘密ではない固定の値）の1件だけで、値を直し（`0167964f`）、誤検知として除外に足した（`2e901126`・User 承認「確かめて足して」）。足した後は0件 |

残りの心配: 入庫は理論在庫に直接効くので、AI の読み間違い（伝票の数・単位）がそのまま入る。試しの結果を利用者に見せる流れを道具の説明で求めているが、
利用者が「そのまま入れて」と頼めば AI は確認なしで記録できる。気になれば、入庫だけは必ず試しを1回挟む（同じ中身の試しの後でなければ記録しない）形にできる。

## 7. ディレクトリに載せる準備（Claude・ChatGPT）

User の言葉（2026-12-15）「現在カスタムMCPとしてしか登録ができないんだけど プラグインで検索したらpanTOpsが出てくるようにしたい」。
申し込みは User がする。コードの側で済ませたこと: 全部の道具の `title` と注釈、OAuth（DCR・PKCE）、`serverInfo` の説明、
ChatGPT のドメインの確かめの口（`GET /.well-known/openai-apps-challenge`。秘密 `OPENAI_APPS_CHALLENGE` を入れるまで404）。

Claude（出典: claude.com/docs/connectors/building/submission、2026-12-15 に確認）: 申し込みは claude.ai/directory/manage（有料プランの人）。

- 要る物: HTTPS の MCP の URL、説明の URL（使い方）、プライバシーポリシーの URL、問い合わせ先、アイコン、
  審査用のテストの店（品目・棚卸・やることが入った店と、その管理者のログイン）、一覧の文（名前100字・一言200字・説明2,000字・分類）、会社名とサイト。
- 決まり: Anthropic Software Directory Terms・Policy に従う。7つの方針の確認（金銭の取引・プロンプトの注入など）。

ChatGPT（出典: developers.openai.com/apps-sdk/deploy/submission、2026-12-15 に確認。ページの終わりの1割は読めていない）:

- 要る物: OpenAI の組織での個人か事業者の確認（表示する開発者名）、`websiteURL`・`supportURL`・`privacyPolicyURL`・`termsOfServiceURL`（すべて HTTPS・同じ発行者と分かること）、
  アイコン、ドメインの確かめ（OpenAI が出す文字を `/.well-known/openai-apps-challenge` で返す）、
  審査用のテストの店（2段階認証なしで入れること）、うまくいく試し5つ・動かない試し3つ（文・使う道具・結果）、試しを見せる動画の URL、版の説明。
- 決まり: 公開の MCP は鍵や固定の Bearer は不可で OAuth（DCR 可）。

無才君が用意するもの（コードではできない）:

1. 名前の入っていない URL（§8）。両方とも「同じ発行者」が分かる URL を求めるので、先に決める
2. プライバシーポリシーに「AI とつなぐ」の節を足す（AI の会社へ何が渡るか・取り消し方）。今のポリシー（`app/public/privacy.html`）には AI の接続の記載が無い
3. 審査用のテストの店とログイン（2段階認証なし）
4. アイコン（今の `app/public/icon-512.png` を使えるか）と一覧の文
5. ChatGPT: OpenAI の組織の確認と、ドメインの確かめの文字を秘密に入れる（`wrangler secret put OPENAI_APPS_CHALLENGE`）
6. ChatGPT: 試し8つと動画

## 8. URL に名前が入っている場所

User の言葉（2026-12-15）「pantopsのurlに私の名前が入っているので実装が終わったら変更したい」。まだ変えていない。

- 名前が入っているのは **Worker の URL** `https://inventory-sync.<アカウントの workers.dev の名前>.workers.dev`。
  AI が入れる MCP の URL（`…/mcp`）も OAuth の発行者（issuer）もこの Worker の origin から作るので、ここに名前が出る。
  画面の URL（`inventory-app-c40.pages.dev`）には入っていない。
- リポジトリで名前を書いているのは16ファイル・25か所（workflow の `VITE_SYNC_WORKER_URL`・production-backend の確かめ・`app/public/_headers` の CSP・
  `app/.env.example`・`quality/egress-allow.json`・運用のスクリプト・文書）。MCP の URL・issuer はコードに書かず、届いた origin から作る。
- 変え方は2つ:
  1. **独自のドメイン**（例: `api.<買ったドメイン>`）を Cloudflare に足して Worker に付ける（おすすめ）。ドメインの購入と DNS は User。
     古い workers.dev の URL はしばらく残して両方で動かせるので、画面・AI を順に移せる。ディレクトリの「同じ発行者」にも合う。
  2. workers.dev の名前を変える: アカウントの全部の Worker の URL が一度に変わり、画面がすぐ止まる。おすすめしない。
- 変えたときに起きること: つないだ AI は新しい URL でつなぎ直す（OAuth の登録・トークンは発行者ごとのため）。手で入れた鍵（`pak_`）はそのまま使えるが、AI 側の URL を書き換える。
  画面は新しい URL で build し直し、CSP（`_headers`）・`ALLOWED_ORIGIN`・workflow・運用のスクリプト・文書を同じ commit で直す。
  ディレクトリに出した後に変えると申し込み直しになるので、**申し込む前に変える**。

## 9. 本番に出す手順（User）

1. Actions の `Production Backend` を branch=develop・step=preflight で押す（新しい migration は無い）
2. step=apply・confirm=`APPLY-PRODUCTION` で押す（本番 Worker → 同じ commit の画面）
3. AI 側で道具の一覧を読み直す（ChatGPT は設定 → アプリ → pantops で更新、Claude は新しい会話）。許可はメニュー「AI とつなぐ」で足せるので、つなぎ直しは要らない
   （画像の `items.image`・業務を直す `tasks.edit` は、前につないだ AI にはまだ付いていない。メニューの「許可」で足すか、つなぎ直す）
