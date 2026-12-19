# 2026-12-19 15:30 MCP 回りの確認と直し

- 依頼: User「MCP回り確認してほしい」→ 確認の結果を見て「ここで全部直してください」
- 確認した範囲: Worker の MCP の入口・OAuth（DCR・CIMD・PKCE・トークン）・許可（ai_keys の scopes）・道具 19個と、アプリの「許可する」画面。店の境界・トークンの取り消し・画像の取り寄せの守りは問題なし
- 直した（テストを先に入れ、今のコードで落ちるのを確かめてから直した）:
  - 書き換えうる道具（update_task・update_checklist・save_template・set_item_images）に `destructiveHint: true`、URL を取りに行く set_item_images に `openWorldHint: true`（f99f9c67・04c0a316。元 ed571ede・1ce6be8f・1d44a13d）。Claude の審査基準「変える・消す道具は destructiveHint: true」
  - AI への最初の説明（instructions）と serverInfo が「今ある記録の変更・削除はできない」のままだった → 直せるもの・できないことを書き直した（065251a2・48556221。元 576048e2・1ce6be8f・1d44a13d）
  - record_stock_in: 人が取り消した AI の入庫と同じ中身が来ると、24時間以内は取り消しが黙って外れ、過ぎると「元に戻せません」で記録できなかった → 取り消した時刻から次の ID を決めて別の記録にする（3ab5ae91。元 576048e2）
  - save_template で直す許可（tasks.edit）が無いときも、ほかの道具と同じく -32003・403 で許可を求める（9856e966。元 1ce6be8f）
- 文書: docs/mcp-server.md（注釈・instructions・入庫の取り消しのあと・403）
- 検証: worker typecheck・test（1,462）、app typecheck・test:gate（1,888）・build、E2E gate（42＋2）、check-structure・check-rules・check-docs-links・check-api-contract
- 本番: Worker の変更なので、本番に出るのは User が Production Backend のボタンを押したとき
- version: 0.295.8
- 残件: なし
