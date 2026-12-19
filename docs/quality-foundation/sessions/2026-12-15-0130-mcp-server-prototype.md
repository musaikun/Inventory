# 2026-12-15 MCP の入口の試作（feature/mcp-server）

- 依頼（User）: 「今のpantopsをmcpを構築して、AIが操作できるようにしたい」。設計は [mcp-server.md](../../mcp-server.md)
- 変更（`feature/mcp-server` だけ。develop には入れていない）:
  - migration 0054 `ai_keys`（店ごとの AI 用の鍵。ハッシュだけ）・`scripts/migrate.sh`・アカウント削除で消す
  - `POST /mcp`（MCP Streamable HTTP・状態なし）と道具6つ（読む5つ＋ add_task）。鍵の発行・一覧・取り消し `/store/:code/ai-keys`
  - 新しいファイルだけに置き、既存は index.ts の経路の追加・accountDeletion.ts の1行・d1Rows.ts の型だけ
- 検証: worker typecheck 0・worker test 1,351（新しい mcp.sqlite.test.js 12件を含む）・check-structure・check-rules・check-docs-links・check-api-contract。lint と app 側は手元で回していない（app は触っていない）
- version: 上げていない（feature ブランチ。develop へ取り込むときに上げる）
- 残件: User の判断（使う AI・出すプラン・鍵を出せる人・取り込みと本番 D1 への 0054・公開）。次の段は mcp-server.md §4
