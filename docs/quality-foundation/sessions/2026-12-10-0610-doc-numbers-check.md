# 2026-12-10 06:10 文書の数値と constants.js を突き合わせる（v0.284.31）

- 依頼（User）: 文書運用の診断の改善案②「も続けて実装して」
- なぜ: 操作履歴の上限を 5,000 にして（2026-08-26・`8691ddd3`）から3か月半、プライバシーポリシー 1,000・api-design 500・data-safety 200 のままだった。`covers` は「古いかも」までで、値の違いは拾えない

## 変更

- `scripts/check-docs-links.mjs`: 数のすぐ後（8文字以内）に定数の名前（`` `NAME` `` か `<!-- NAME -->`）があれば、`worker/src/constants.js` の値と照らす。
  単位: `_MS` は 秒・分・時間・日、`_BYTES` は KB・MB（1000 でも 1024 でも可）。記録（sessions・decisions・tasks・research）は見ない。`app/public/privacy.html`・`terms.html` も見る。合わないと非ゼロで終わる（CI の docs 検査・関門）
- 定数の名前を添えた: プライバシーポリシー（md と html・コメントで: トークン30日・チャット200件・操作履歴5,000件・24時間・15分・7日間）、security-review（トークン・ログインと IP と登録の回数と窓）、api-design（トークン30日・入れ替え24時間・receipt 7日）、non-functional（本文の上限・WebSocket・訂正3日・復元24時間・トークン・削除）。照らす数値は 42件
- 見つけた誤り: non-functional の「アカウント削除: 申請から 7日で消す」→ 申請したらすぐ消し、匿名の控えと墓標だけ7日残す（`account-deletion-contract.md` の手順 5・6）
- AGENTS.md「文書の同期」・`docs/ci-cd.md`・lessons に1行ずつ。d1-recovery-runbook に reviewed（accountDeletion.js は export を足しただけ）

## 検証

- 仮の文書で「1,000件（`MAX_AUDIT_LOG`）」「2MB（`MAX_CONFIG_BYTES`）」が落ち、「30日（`TOKEN_EXPIRY_MS`）」「200件<!-- MAX_CHAT_MESSAGES -->」「15分（`LOGIN_WINDOW_MS`）」は通る
- `node scripts/check-docs-links.mjs` OK（42件）・`node scripts/status.mjs --check` OK・`cd app && npx vitest run src/utils/legalPages.test.js` 47 passed・`cd worker && npm test` 903 passed・`cd app && npm run build`

## 残件

- 改善案③（判断記録に「結果」）は User の指示待ち
- constants.js 以外にある値（エラーの記録30日・招待10分・開いていた時間90日など）は対象外。必要なら constants.js へ寄せる
