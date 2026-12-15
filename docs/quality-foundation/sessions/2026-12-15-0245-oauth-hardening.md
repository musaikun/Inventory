# 2026-12-15 AI の登録口に回数の上限・知らない AI に注意（0.287.1）

- User の依頼: 「1と2を直して」（1 = `/oauth/register` に IP ごとの上限、`/oauth/token` の本文の大きさ。2 = 名乗りの偽装に、公式でない戻り先なら許可画面で目立つ注意）
- 変更:
  - 1: `/oauth/register` に IP ごとの上限（1時間（`REGISTER_WINDOW_MS`）に60回（`OAUTH_REGISTER_MAX_PER_IP`）、超えると429）。Claude は接続のたびに登録し、出口の IP を共有するので高めにした。`/oauth/` の本文は16KB（`MAX_SMALL_BODY_BYTES`）まで。
  - 2: `worker/src/oauthTrust.ts` を足し、戻り先が Claude・ChatGPT の公式（docs/mcp-server.md に出典）なら known、この端末の中（localhost）なら local、ほかは unknown。許可画面は unknown なら赤い注意と「自分でつないだ AI だと分かっている」のチェックが無いと許可できない。local は黄色の注意。
- 検証: worker の vitest 1396件、`tsc --noEmit`、check-structure・check-rules・check-docs-links・check-api-contract、health の node テスト。app の lint・typecheck・テストは CI で見る。
- 残件: 本番への反映は User の production-backend のボタン（migration 0054 を含む。docs/mcp-server.md §6）。lint の警告数（基準 915）は手元で数えていない。
