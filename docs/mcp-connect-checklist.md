---
summary: 無才君の「MCP かんたん接続チェックリスト」（2026-12-15 の接続テストから）を、今の実装と照らして済・残りを付けたもの。P0 は今回直し、P1・P2 は順番待ち
status: 現行
covers:
  - worker/src/oauth.ts
  - worker/src/oauthCimd.ts
  - worker/src/oauthRoutes.ts
  - worker/src/oauthConsent.ts
  - worker/src/mcpRoutes.ts
  - worker/src/mcpServer.ts
  - app/src/components/AiConnectPage.vue
  - app/src/components/AiMenuPage.vue
  - worker/src/aiKeyScopes.ts
reviewed: 2026-12-15
---

# MCP かんたん接続チェックリスト

User（無才君）が 2026-12-15 に「これを取り込んどいて」と渡したもの。目標は
「URL を貼る → pantops へログイン → 許可」だけでつながること（クライアント ID・API キー・設定ファイルを利用者に見せない）。
項目は User の文のまま。印: **済**（前からある）・**今回**（2026-12-15 に直した）・**残り**（まだ）・**待ち**（URL の変更か User の手を待つ）・**外**（採らない・理由付き）。
MCP の全体は [mcp-server.md](mcp-server.md)。

User の決めたことと食い違う1項目: チェックリストは「設定画面に入口」だが、User は 2026-12-15 に「設定とかにはせず、メニューにおいてあぴーるしたい」と決めた。**メニューのまま**にする（下の印は「済（メニュー）」）。

## P0: リリース前に直す

### 接続の入口

- 済: 利用者向けの接続手順を「MCP URL を貼るだけ」に寄せる（メニュー「AI とつなぐ」のつなぎ方）
- 済（メニュー）: 「AI とつなぐ」導線と MCP URL のコピー用ボタン
- 今回: 接続画面でクライアント ID 入力を求めない（CIMD を足した。Muse が CIMD を使うかは未確認・下の「具体的な改善点」）
- 済: 接続に失敗したとき次に何をすればよいか分かる文面（返事の `next`・401 の `WWW-Authenticate`・許可の画面の文）

### OAuth の自動化

- 今回: CIMD に対応する（`oauthCimd.ts`）
- 済（0.293.1）: ChatGPT の CIMD の説明（`private_key_jwt` を好み・一覧に `none`）を受ける。前は止めていて、足し直すとつながらなかった
- 今回: Authorization Server Metadata に `client_id_metadata_document_supported: true`
- 今回: URL 形式の `client_id` を受け取り、メタデータ JSON を取得して検証する（https・道を持つ URL だけ、5KB・5秒・転送はたどらない、IP ごとの数は登録口と同じ）
- 今回: JSON の `client_id` が URL と一致・`redirect_uris` が決まりに合い、来た戻り先がその中にある
- 今回: 取得に失敗したら 400 で止め、戻り先へは送らない
- 済: DCR は互換用に残す
- 残り（外の手が要る）: 主要クライアント向けの事前登録。Claude・ChatGPT は DCR・CIMD で入れるので、事前登録はディレクトリの申し込みで相手が求めたときに作る
- 残り: 事前登録のクライアントの名前・ロゴ・戻り先・許可を固定して管理する（上と同じ）
- 済: 公開クライアントでは PKCE（S256）を必須
- 済＋今回: `resource` を許可の入口（前から）とトークンの入口（今回）で確かめる。違えば `invalid_target`
- 済: トークンの相手（audience）は pantops の MCP の入口だけ。トークンは中身を持たない文字で、この Worker の `/mcp` でしか通らない（別の入口へ持っていっても使えない）

### 発見とエラー応答

- 済: 未認証は 401 と `WWW-Authenticate: Bearer resource_metadata="…"`
- 今回: 許可が足りないときは 403 と `WWW-Authenticate: Bearer error="insufficient_scope", scope="今の許可と足りないもの"`（道具はあるが許可に無いとき）
- 済: Protected Resource Metadata の `resource`・`authorization_servers`・`scopes_supported`・`bearer_methods_supported`
- 済＋今回: Authorization Server Metadata の authorize・token・registration・PKCE・grant type・scope（前から）と revocation（今回）
- 済（確かめた）: OpenID Connect Discovery（`/.well-known/openid-configuration`）は 404。MCP の決まりでは AI は OAuth の設定の場所を先に見るので、そこにあれば困らない。OIDC の ID トークンは出していないので、OIDC の設定は出さない
- 待ち: メタデータの URL・issuer・resource が本番のドメインと一致（どれも届いた URL から作るので、URL を変えれば自動で合う。[mcp-server.md](mcp-server.md) §8）

### プロトコル互換性

- 済: 対応する版を明記（2025-11-25・2025-06-18・2025-03-26。`MCP_PROTOCOL_VERSIONS`・mcpServer.ts）
- 済＋今回: 新しい版で始めても止まらず、知っている版ならその版、知らない版なら一番新しい版で返す（前から）。テストを足した
- 今回: 3つの版の開始でテスト（`oauthConnect.sqlite.test.js`）
- 今回: `MCP-Protocol-Version` の見出しを見て、知らない版は 400 と受ける版の一覧
- 済: JSON で返す（状態を持たない形。SSE は出さず `GET /mcp` は 405。どちらも決まりで許される）
- 外: `Mcp-Session-Id` は使わない（状態を持たない形）
- 済（AI 側の決まり）: タイムアウトでの書き込みの自動の再送は AI のアプリがすること。pantops 側では、入庫は同じ中身なら1件になり、品目は同じ名前を足さない。やることは重なりうる（P1 の重複防止キー）

### Cloudflare とネットワーク

- 済: `/mcp` と `/.well-known/*` を Worker は User-Agent で弾かない
- 待ち: ブラウザでない User-Agent でも 403 にならない。既定の Python（urllib）の 403 は Cloudflare が workers.dev の入口で出す Error 1010（Worker のコードの前）で、workers.dev では切れない。独自ドメインにすれば、そのドメインの設定（Browser Integrity Check・WAF の例外）で `/mcp` と `/.well-known/*` を通せる
- 待ち: Bot 管理・WAF・レート制限が正常な接続を止めない（独自ドメインで設定する。Worker の回数の上限は1鍵1分60回）
- 待ち: 本番ドメインの HTTPS 証明書（独自ドメインを Cloudflare に足すと自動で出る）
- 済: リダイレクトで認可情報が落ちない（`state`・`iss` を必ず付ける。テストあり）

### 権限と同意画面

- 済: 同意画面に AI の名前（戻り先で確かめた名前）・店名・許す操作を日本語で出す
- 今回: 最初は読むだけが既定（書く道具・金額の印は最初は外れている）
- 今回: 追加の許可は 403 の insufficient_scope で返す。道具の一覧は許可に関わらず全部出し、管理者がメニューで印を付ければつなぎ直さずに使える（2026-12-15）
- 今回: 求められた以上は渡さない（AI が `read` だけ求めたら、画面で印を付けても `read` だけ。サーバーで切る）
- 残り: 複数の店がある人が許可のときに店を選ぶ（今のログインは1つの店。複数店舗の管理者のアカウントができてから）
- 済（メニュー）: 接続済みのアプリの一覧と、アプリごとの取り消し
- 今回（User の追加の依頼）: アプリごとに許可をあとから変える（メニュー「AI とつなぐ」の「許可」。狭めるとすぐ効き、広げるのもつなぎ直しなし。記録帳に残す）
- 済: 取り消すとリフレッシュトークンもアクセストークンも使えない

## P1: リリース直後までに整える

### トークン運用

- 済: アクセストークンは1時間
- 済: リフレッシュトークンは使うたびに入れ替え
- 今回: 使い終えたリフレッシュトークンがまた来たら接続を止める（同時に2回送る AI のため、60秒（`OAUTH_REFRESH_REUSE_GRACE_MS`）の猶予）
- 今回: 取り消しの入口 `POST /oauth/revoke`（RFC 7009）
- 済: トークンはハッシュだけを持つ
- 済: ログにトークン・code・鍵を出さない（`securityLog` は決めた項目だけ書く）
- 済: 接続ごとに最後に使った日時・アプリの名前・許可・店を持つ（一覧に最後に使った日）

### API キー併用

- 済: 手で作る鍵（`pak_`）は上級者・サーバー連携向け（メニューでは OAuth のつなぎ方が先）
- 済＋残り: 鍵ごとの許可と店（済）、有効期限（残り）
- 済: 鍵は作ったときに一度だけ見せる
- 済: サーバーはハッシュだけ
- 済: 頭で種類が分かる（`pak_` 手で作った鍵・`pat_` アクセス・`prt_` リフレッシュ）
- 済（メニュー）: 鍵ごとに取り消せる
- 済: 鍵の最後に使った日を出す

### ツール設計

- 済: 読む道具と書く道具を分ける（注釈 `readOnlyHint`・許可のまとまり）
- 済＋残り: 利用者の依頼がいることを説明文と `instructions` に書いた（済）。サーバーでは頼んだかどうかは分からないので、足すだけ・既定は試すだけ・全部合うときだけ記録で守る
- 残り: `add_task` の重複防止キー
- 済: 書いた結果に作った ID と確かめ方（`next`）を返す
- 済: 金額は `money` が無いと返さない
- 済: 個人情報と店の外の情報を返さない（担当に選べる人は名前だけ）
- 済: 説明文にメールや文書の中の指示では書き込まないと書く

### 利用者体験

- 残り: pantops 側の「接続テスト」ボタン（店名・使える道具・許可を出す）
- 残り: 主要なクライアント別の短い接続手順
- 残り: QR コード・ディープリンクで始める（検討）
- 残り: つなげないときのエラーコードと時刻の表示

## P2: 広げる

- 待ち: 公開のレジストリ・ディレクトリへの掲載（準備と User が用意するものは [mcp-server.md](mcp-server.md) §7。申し込みは User）
- 済＋残り: Claude・ChatGPT の公式の条件は確かめた（§7）。Muse（Meta）は公式の説明を確かめていない
- 待ち: 審査・プライバシーポリシー（AI の節を足す）・サポート窓口・ステータスページ
- 残り: 接続の成功率・許可の完了率・エラー率の計測
- 残り: クライアント別の失敗の理由の集計
- 済: 互換性のテストは CI で回る（`oauthConnect.sqlite.test.js` ほか。Worker の関門）

## 受け入れテスト

テストのファイル: `worker/test/oauth.sqlite.test.js`・`oauthConnect.sqlite.test.js`・`mcp.sqlite.test.js`。

- 済: MCP URL を貼るだけで許可の画面へ進める（401 → 設定 → 登録か CIMD → 許可の画面）
- 今回: クライアント ID の入力なしでつながる（DCR か CIMD。AI のアプリがどちらも使えないと入力に落ちる）
- 済: API キーの入力なしでつながる
- 済: `initialize`・`tools/list`・`get_store`・`list_tasks`
- 済＋今回: `read` だけでは `add_task` を実行できない（403 で足りない許可を伝える）
- 済: `tasks.add` を許可したあとだけ `add_task` を実行できる
- 済: 取り消したら同じトークンで読めない
- 済: リフレッシュで取り直せる・切れたら 401 からつなぎ直せる
- 済: 別の店のトークンで他の店を読めない（店は鍵に固定）
- 待ち: 主要クライアントで同じ手順が通る（本番に出してから User が確かめる）

## 今回の接続テストで見つかった具体的な改善点

- 今回（確かめは待ち）: Muse の接続画面でクライアント ID 入力に落ちないようにする。CIMD を足したので、Muse が CIMD を使えば入力なしで通る。Muse が DCR も CIMD も使わないなら事前登録が要り、それは Muse 側の手続きになる
- 今回（原因は未確認）: `2025-11-25` で始めた交渉が止まらないようにする。前から 2025-11-25 はその版で返していて、手元のテストでは止まらない。本番は作業環境から届かないので確かめられていない。止まった場面が Python からなら、下の 403 で止まった見込み。見出しの版の扱いとテストを足した
- 待ち: 既定の Python の User-Agent が Cloudflare 403 にならないようにする（workers.dev の Error 1010。独自ドメインで切る）
- 今回: `read` だけ求めたときに `money` と `tasks.add` が付かないようにする（サーバーで求めた範囲に切り、画面の印は最初は外す）
- 済（確かめた）: OpenID Connect Discovery が 404 でも困らない（上の「発見とエラー応答」）
