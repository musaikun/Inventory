# 2026-12-10 — privacy の件数の訂正・文書全体の精査・AI の使い方のまとめ

- User 依頼: 「それで直して」（privacy）・「もう一度文書全体を精査して」・「AI の使い方をまとめて」
- version: 0.284.23 → **0.284.24**

## privacy（User 承認）
- `app/public/privacy.html` §6 と `docs/legal/privacy-policy.md`: 同期ルームの「チャット・操作履歴 各最大200件」→「チャット最大200件・操作履歴最大5,000件」（コードの `MAX_AUDIT_LOG`）。
  最終改定 2026-12-10。`legalPages.test.js` 47件 OK。data-safety-audit・DOC-004 の該当を消した

## 文書の精査（消したもの）
- 完了したタスクの詳細 15件（AUDIT-001・CLOCK-001・OBS-001・REC-001〜005・SEC-006・SYNC-001・SYNC-005・TEST-003・UI-005・CAP-001・backlog）。
  今も通用する残りは現行文書へ移した: sync-spec の既知gap（ack と送り直しの冪等・在庫の1キーの大きさ）、
  security-review の残課題（端末からの操作ログの送信・指紋より前の書き換え・封の一巡。S-09 は解消と明記）。REF-001・PERF-001 の中身は task-list の行へ
- DOC-003・REPO-002 を完了にして行と詳細を消した（DOC-003 の残りは DOC-006 で済んだ）
- `quality-foundation/README.md`（AGENTS.md と docs/README.md の写し）と `bug-reports.md`（2026-07 で止まり全件 DATA-002 に統合済み）を消した
- task-list の「統合済みの課題」から解消した行を消した
- リンクを外した: 古い session 記録6件、D-022・D-029・DATA-002・data-model-design（CAP-001 → D-059）

## 文書の精査（直したもの）
- working-agreement: 完了したら行を消す・残件を現行文書へ移してから詳細を消す、decisions は1件1ファイル、push 後に CI を確かめる
- feature-checklist: DO のキーの大きさ（auditLog は塊）・CORS はクローズ・変更の記録（change_log）・`reviewed` を今日に・test-cases へ台本化

## AI の使い方
- `docs/ai-usage.md` を新しく作った（いまの形の事実・うまくいっていること・伸ばせるところ・頼み方の型・用語）。docs/README に足した

## 検証
- `node scripts/check-docs-links.mjs` OK（255 files）・`status.mjs` の古い候補 0件・`cd app && npm run build` 成功・legalPages 47 passed
- 次: User の判断待ちを `STATUS.md` で週1に見る（ai-usage §3-4）。将来設計・保留の文書は触るときに照合
