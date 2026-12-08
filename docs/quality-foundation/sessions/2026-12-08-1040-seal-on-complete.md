# 2026-12-08 — 操作ログの指紋を完了の直後に・毎時の処理は拾い直しだけ（REC-004 の続き）

- version: 0.284.3（patch）
- User 依頼: 「順次対応していきたい」→ 記録の見直しの 2（指紋までの空白）・3（毎時の処理が完了済みを全部たどる）

## 変更

- 完了の要求が成功したら、その棚卸の操作ログの指紋を記録帳へ（`sealCompletedSession`・waitUntil）。以前は最大で約70分あいていた
- 毎時の処理は、完了から30日以内で、最後の指紋より後に届いた行がある棚卸だけ（`sealSessionAudits`）。migration 0053（completed_at の索引）
- docs: tasks/REC-004.md 追記、project-status、scripts/migrate.sh

## 検証

- worker vitest 895 passed・lint、e2e core 37 passed、docs検査

## 残り

- 本番: Worker と migration 0053（順番はどちらでもよい）。REC-003 の migration 0052 は Worker の後
- 記録の見直しの 4（外に示す）・5（保存期間）は User の判断待ち
