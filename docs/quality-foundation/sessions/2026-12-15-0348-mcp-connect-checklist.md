# 2026-12-15 MCP: 無才君の接続チェックリストを取り込み、P0 を直す（0.290.0）

- User の依頼: 「これを取り込んどいて」（MCP かんたん接続チェックリスト。2026-12-15 の接続テストから）。
- 変更:
  - チェックリストを docs/mcp-connect-checklist.md に置き、項目ごとに 済・今回・残り・待ち・外 を付けた。「設定に入口」は User の決めたメニューのまま。
  - 許す範囲: AI が求めた範囲のうち印を付けたものだけ（サーバーで切る）。許可の画面の印は最初は外す（読むだけが既定）。
  - 許可が足りない道具は 403 と insufficient_scope（-32003）。`MCP-Protocol-Version` が知らない版なら 400。
  - CIMD（URL のクライアント ID。oauthCimd.ts）、`POST /oauth/revoke`、トークンの入口の resource の確かめ、リフレッシュトークンの使い回しで接続を止める（60秒の猶予）。
- 原因の見立て: 既定の Python の 403 は Cloudflare が workers.dev で出す Error 1010（Worker の前）。独自ドメインで設定して切る。
  2025-11-25 で止まった件は手元では再現せず、本番は作業環境から届かないので確かめていない。
- 検証: worker vitest 117 files・1432 件 OK、tsc OK、check-structure・check-rules・check-api-contract・check-docs-links OK、関数の大きさ OK、gitleaks 0件。
- 残件: P1（add_task の重複防止キー・鍵の有効期限・接続テストのボタン）、P2、URL の変更（独自ドメイン）、本番反映（User）と主要クライアントでの確かめ。
