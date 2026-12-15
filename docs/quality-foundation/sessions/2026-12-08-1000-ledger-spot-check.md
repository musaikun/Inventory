# 2026-12-08 — 記録の封の抜き取り検査（REC-005）

- version: 0.284.2（patch）
- User 依頼: 「順次対応していきたい」→ 記録の見直しの 1 から

## 変更

- `useLedgerCheck.js`: 管理者の端末が開くたびに古い封を2つ無作為に選び、つながり・中身・操作ログの指紋を計算し直す（`spotCheck`）
- docs: task-list、tasks/REC-005.md

## 検証

- app vitest（useLedgerCheck 9）・test:gate 1542 passed・lint・build OK、docs検査

## 残り（記録の見直しの続き）

- 2 完了から指紋までの10分 / 3 毎時の処理が完了済みを毎回たどる / 4 外に示す証拠 / 5 保存期間（RET-001・User 判断）
