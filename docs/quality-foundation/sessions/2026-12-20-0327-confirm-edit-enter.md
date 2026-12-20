# 2026-12-20 03:27 品目の編集で Enter を押したら保存する

- 依頼: User「Enter を保存に直して」（REF-001 の 21回目で見つけた不具合）
- 原因: 数量シート（ConfirmModal）のキー入力は、編集の画面でも Enter で数の確定（confirm）を出していた。編集のつもりで棚卸の数が入る
- 変更（5c5593d）: 編集のときの Enter は保存（edit-save）。欄の中・外どちらも同じ。テストは先に直して、直す前のコードで2件落ちることを確かめた
- 検証: `test:gate`（1,891）・`test:ui`（1,042）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・画面の E2E 全部（72）
  - E2E と同時に回した `test:ui` で `InventoryTable.cells.test` の「手で足した品目は編集・削除できる」が1回落ちた。単独で3回・全体でもう1回回して通った。負荷が高いときの揺れとみる。続くなら待ち方を見直す
- version: 0.295.17
