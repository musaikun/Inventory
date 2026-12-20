# 2026-12-19 14:33 REF-001 App 側 13回目: ルームへの接続を TS へ

- 依頼: User「すすめます」（`_connect` を TS へ）
- 変更: useSync.js 559 → 272 行（500行を切り、大きなファイルの記録から外れた）。ルームへの接続（名乗り・打ち切り・つなぎ直し）と届いたメッセージの振り分けを `syncConnect.ts` へ型を付けて移した（75d74ef）。ルームから届いた中身は文字のときだけ読む・エラーの理由と招待のセッションは文字のときだけ使う。普段の動きは変わらない。`syncInbound.test` は振り分けの種類を `syncConnect.ts` から読む
- テスト: 壊しても落ちなかった所（34か所中 25か所）のうち、意味のある16か所を `useSync.connect.test` で先に留めた（8214e86）。移す前のコードで通る。残る9か所はほかの所が同じ働きをしていて、壊しても動きが変わらない。画面に戻ったときのつなぎ直し（間の数え直し）は、テストごとに読み直したモジュールの聞き手が document に残るため留められていない
- 検証: `test:gate`（1,888）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・画面の E2E 全部（72）
- version: 0.295.7
- 次: useSync.js そのものを `.ts` へ改名して型を付ける（AGENTS.md の主要ファイル一覧・sync-spec などの参照も直す）。その後 InventoryTable.vue など大きな画面
