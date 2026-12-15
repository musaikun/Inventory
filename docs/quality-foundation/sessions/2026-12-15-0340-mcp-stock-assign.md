# 2026-12-15 MCP: AI が自分で直せる取り込み・返事の「次にすること」・入庫の一括登録・担当者指定・docs（0.289.0）

- User の依頼（コーディネーター経由）: 「メールで品目一覧のファイルを…そのままAIが…ズレや取り込み失敗までを治してインポートする」
  「Pantopsがわの反応もAIがしっかりわかるようにする必要があるね」「この辺りのdocsもまとめておいてください、品質とマイグレーションに相違が起きないことと、セキュリティもね」
  「品目の一括登録 / 入庫の一括登録 / インポート前のプレビュー / タスクの担当者指定」（メールの文面だけでの登録も想定）。
- 変更:
  - 品目の取り込み: 行ごとに直す欄・期待する形・来た値（error）、分類・単位のゆれを今あるものへそろえる（aligned）、新しい分類・単位の候補、似た品目。
  - 返事: 道具の誤りは structuredContent に error・next、入口の誤り（401・429・413・400）は error.data.next。429 に Retry-After。
  - `/mcp` の本文の上限が16KBだった不具合を直し、256KB（`MAX_MCP_BODY_BYTES`）に（300行の取り込みが通らなかった）。
  - 入庫: `record_stock_in`（まとまり stock.in。既定は試すだけ・全部合うときだけ記録・同じ中身は ID が同じで二重にならない・未来と31日より前は断る）。
  - やること: `add_task` に担当（assignee。オーナーと承認済みのスタッフだけ）、`list_staff`。
  - ChatGPT のドメインの確かめの口 `GET /.well-known/openai-apps-challenge`（秘密 OPENAI_APPS_CHALLENGE まで404）。
  - 許可の画面とメニューに「入庫を記録する」。docs/mcp-server.md をまとめ直した（品質・TS 移行・セキュリティ・ディレクトリの準備・URL の名前）。
- 検証: worker vitest 116 files・1416 件 OK、worker tsc OK、check-structure・check-rules・check-api-contract・check-docs-links OK、関数の大きさ OK。
  app の typecheck・lint・テストは手元に node_modules が無いので CI を正とする。
- 残件: 本番 Worker への反映（User が Production Backend を押す）、AI のつなぎ直し、URL の名前の変更（独自ドメイン）、ディレクトリの申し込み（User）、
  無才君の接続チェックリストの取り込み（次の作業）。
