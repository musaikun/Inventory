# 2026-12-15 MCP: 道具の一覧を許可に関わらず全部出す（0.293.0）

- User の報告: AI から「権限は反映されていますが、MCPの操作ツールが更新されていません」「タスクも現時点では担当者指定ができず、全員向けで登録しています」
- 原因: (1) `tools/list` は許可のある道具だけを返していた。AI のクライアントは一覧を覚えて使い回し、状態なしのこのサーバーは `tools/list_changed` を送れないので、
  許可を広げても道具が増えなかった。(2) AI 側の一覧は、本番が a72432f7 だったころ（add_task に担当の引数が無く、record_stock_in も無い）につないだときのまま。
  本番 Worker（7087a76b）には担当の引数も入庫の道具もある。
- 変更: `tools/list` は許可に関わらず全部を返す（使えるかは呼んだときに見て、無ければ 403 insufficient_scope）。読む以外の道具の説明に要る許可を書く。
  許可が足りないときの `next` を「管理者がメニューで印を付ける（つなぎ直し不要）」に。説明（INSTRUCTIONS）と画面の注意書きも合わせた。
- 一度だけ要ること: AI 側で道具の一覧を読み直す（ChatGPT は設定 → アプリ → pantops で更新、Claude は新しい会話）。以降は許可を変えても読み直しは要らない。
- 検証: worker vitest 1438 件 OK、tsc OK、check-structure・check-docs-links・check-api-contract OK。
- 残件: 本番反映（User・Production Backend。migration なし）。
