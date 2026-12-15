# 2026-12-10 04:30 文書どうしの矛盾・重複を突き合わせ（v0.284.28）

- 依頼（User）: 「まだ古い文書は残っていないか？ 矛盾や重複、仕様との相違はないか？」
- やり方: 複数の文書に出る数値・事実（料金・トークン・操作履歴とチャットの件数・Time Travel・回数制限・PIN の桁・タブ数・migration）を grep で並べ、`worker/src/constants.js` などと照合

## 直した

- roadmap: 「トークンを D1 にハッシュで持つ ⬜ 今は値のまま」→ ✅（2026-10-08 から `h1:` の SHA-256 だけ。security-review と矛盾していた）
- api-design: 完了の metadata の `entryLog`/`auditLog` は 500 → 5,000（`MAX_SNAPSHOT_LOG_ENTRIES`）
- data-safety-audit: DO audit 最大200 → 5,000（`MAX_AUDIT_LOG`）
- proposals（ログインの見直し）: 背景の「4桁PIN・3タブ」に、オーナーも6桁（D-036）・登録停止中は出さない（D-056）と注記
- 重複: project-status の「できること」表を消し、roadmap の「柱ごとの状態」へ一本化（落ちていた項目＝破棄の復元・共有URL・音声/バーコード・アカウント削除を roadmap へ足した）

## 一致していたもの

料金（予定 2,980円・旧 1,980円は PLAY-004 の記録）・トークン30日・チャット200・Time Travel 7日（standards-gap の「Paid 30日」は 12-06 の記録）・ログイン 店15分5回／IP 15分30回・登録 1時間5回

## 検証

- `node scripts/check-docs-links.mjs` OK・`node scripts/status.mjs --check` OK・`cd app && npm run build`

## 残件

- なし
