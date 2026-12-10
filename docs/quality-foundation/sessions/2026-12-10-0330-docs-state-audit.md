# 2026-12-10 03:30 文書の状態をコードと1件ずつ突き合わせ（v0.284.26）

- 依頼（User）: 「文書1つ1つと、現在のプロジェクトを丁寧に照らし合わせて 状態が正しくないものを洗い出す」
- 照合基準: `develop@9a469409`（0.284.25）。本番 Worker は 2026-12-08 `a3aa5ad0`（0.284.7・migration 0053）

## 直した（状態・事実の誤り）

- CF-001・standards/cloudflare.md: 「0.284.6・本番 Worker の更新待ち」→ 本番に出ている（a3aa5ad0 が 0.284.6 を含む）。W4 の `_readJsonBodyWithLimit` は7か所
- OPS-001: 本番 D1 の 0010/0011 未適用は解消済みと注記。privacy の Workers Logs 3日は記載済み。互換日は CF-001 #7 へ。残りは警報の通知先だけ（担当 User）
- WEB-001: 進行中（10-02 から動きなし）→ 保留（D-027）。task file 冒頭に本文が 2026-10 時点の注記
- EVAL-001: 進行中 → 結論が出て完了。`docs/research/app-evaluation-2026-09.md`（記録）へ移した
- TEST-002: 完了（12-07）なのに file が残り、AGENTS.md が E2E の詳細として指していた → 学び4件を lessons、E2E の決まり2件を standards/testing.md へ移して削除。AGENTS の参照先を testing.md に
- ITEM-001: 進行中 → 保留（残り I-6 は古い端末の送信を止める段・D-069 の順）
- DM-001: 「Worker 再デプロイ後」の条件は満たした。PM 判断 → User 判断。UI-001 も PM → User
- DO-001: `RoomDO.js:64` → 行番号を外し、CF-001 #6 と同じものと明記
- AGENTS.md: SyncModal は「変更履歴タブ」ではない（招待・参加者。参加者を押すとその人の履歴）
- non-functional.md: Workers Logs の保持は3日（Free）と記載済み。security-review の照合は 12-10（読み合わせだけ）
- ordering-analytics-design.md: 2026-07 の実装状況に注記（要補充は理論在庫、推奨数は入数単位に切り上げ済み、天気は表示だけ）

## 確かめて直す必要がなかったもの

PLAY-002・PLAY-003・PLAY-004・PRIV-001・SEC-005・CF-002（本番は Wrangler 3 のまま・User のボタン待ちで正しい）・OPS-002・DEP-001・
PROD-001・UI-003・UI-007・RET-001・DOC-004・d1-recovery-runbook・保留の Play 系文書

## 検証

- `node scripts/check-docs-links.mjs` OK・`node scripts/status.mjs` 古い候補なし・`cd app && npm run build`

## 残件（User 判断）

- OPS-001: 警報の通知先（毎朝 Dashboard を見るか、日次 cron で通知するか）
- PLAY-002（P0・レビュー待ち）: 公開gateが後回しの間も P0 のままでよいか
