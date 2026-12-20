# 2026-12-19 13:26 REF-001 App 側 12回目: ルームのメッセージと joined を TS へ

- 依頼: User「はい」（残りのメッセージの処理と joined を TS へ）
- 変更: useSync.js 754 → 559 行。ルームそのもののメッセージ（参加者・完了・チャット・変更履歴・設定・セッション・受付・解散・エラー・入力中）を `syncRoomMsgs.ts`（36dad48）、参加・つながり直し（joined）と再接続の重ね合わせを `syncJoined.ts` へ型を付けて移した（469190d）。使わなくなった import を外した
- 直した: joined の崩れた値で参加の処理全体を止めない（d892b75。値が表でない品目を飛ばす・品目リストの並びは配列だけ・数でない手元の数量は送り直さない）。アプリとルームが作る値ではいつも満たすので普段の動きは変わらない
- テスト: 壊しても落ちなかった所（ルームのメッセージ19か所・joined と重ね合わせ 32か所中 24か所）を `useSync.roomMsgs.test`・`useSync.joined.test` で先に留めた（9cdff14・caac61a）。移す前のコードで通る。直しのテストは直す前に落ちる
- 検証: `test:gate`（1,874）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・画面の E2E 全部（72）
- 残件: `test:ui` の SessionListPage.home 1件（「AI とつなぐ」の期待値が古い・前々回から）
- version: 0.295.5
- 次: `_connect`（約170行）を TS へ。その後 useSync.js そのものを `.ts` に改名（AGENTS.md の主要ファイル一覧も直す）
