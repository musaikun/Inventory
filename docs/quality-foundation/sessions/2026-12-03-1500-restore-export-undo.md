# 2026-12-03 15:00 UTC — 復元: 記録の書き出しと「この変更を戻す」（RET-001 段1）

- 依頼: User「はい」（復元（出力を含む）→ ポリシー改定と告知 → 期間での削除 の順）
- 変更:
  - `GET /store/:code/export`（`worker/src/exportHandler.js`）: やること・チェック表の記録・変更の記録を期間で、1000行ずつ。権限 report、金額と管理者だけの記録は画面と同じ伏せ方
  - 「書き出す」に3種類（`ExportSheet.vue`・`exportBuild.js` の buildTaskRows / buildChecklistRows / buildChangeRows・`useStore.loadExportFromD1`）
  - 「この変更を戻す」（`services/changeUndo.js`・`ChangeLog.vue`・`useConfig.revertItemFields`・`useTasks.taskById`）。今の値が記録の「後」と同じ項目だけ前へ
  - docs: api-design.md、tasks/RET-001.md（段1・決まり）、task-list（RET-001 進行中）
- 検証: worker vitest 860 passed／app vitest 全 passed・build OK／e2e test:core 27 passed／docs検査 OK
- version: 0.256.0
- 残件・次: プライバシーポリシー §6 改定（3か所）と事前告知の文案 → 期間での削除（毎時・店ごと・change_log のトリガーに期間削除の道）。棚卸結果・発注・入出庫のサーバーからの書き出しは削除の段で
