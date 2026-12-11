# 2026-12-11 — AI アシスタントから使う入口（MCP）を提案箱へ

- version: 0.284.63 → **0.284.64**

User: Meta Muse などの AI がメールから拾ったやることを pantops に登録したり、pantops のデータでメールを送れると便利。提案でよい。ログインと費用は問題ないか。

- 変更: `docs/proposals.md` の先頭に「AI アシスタントから pantops を使えるようにする（MCP の入口）」を追加（⬜User確認待ち）。
  ログインは店ごとの権限を絞った鍵（のちに OAuth）、費用は AI 側が持つので pantops に AI の利用料は無い、と整理。
- 検証: `node scripts/check-docs-links.mjs`
- 残件: 提案の採否（User）。実装は D-027 の優先の後。
