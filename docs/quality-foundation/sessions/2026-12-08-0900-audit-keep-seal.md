# 2026-12-08 — 完了した棚卸の操作ログを消さない・封の鎖に入れる（REC-003・REC-004）

- version: 0.284.0（minor）
- User 依頼: 「2と3もタスクにして直して」（取込の上書きで完了した記録が消せる／操作ログが封の対象外）

## 変更

- REC-003: 取込の上書きで操作ログを消さない・記録帳に replace／取り消しに cancel、migration 0052（完了・再開中・上書きされた棚卸の操作ログの削除を止める）
- REC-004: 毎時、完了して10分経った棚卸の操作ログの指紋を change_log（action seal）へ → 封の鎖に入る。管理者の端末で計算し直す。`shared/auditDigest.js`
- docs: task-list、tasks/REC-003.md・REC-004.md、api-design、project-status、scripts/migrate.sh

## 検証

- worker vitest 894 passed・lint、app test:gate 1539 passed・lint・build OK、e2e core＋smoke 39 passed、check-api-contract OK、docs検査

## 残り

- 本番: Worker を先に → migration 0052（User）
- 完了から指紋までの10分は見つけられない。保存期間（RET-001）を決めるときはトリガーも見直す
