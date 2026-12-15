# 2026-12-02 履歴を一覧に・色のタグ・削除した業務（v0.241.0・D-049）

- User: 履歴のカレンダーは不要。棚卸・発注は箇条書きに、種類ごとの色のタグ（他のタブも）。破棄も24時間は出す。入出庫・済んだ業務にもタグ。削除した業務のタブ（モック https://claude.ai/artifact/BVynCT6tmqVzc3B5nyPdKG）
- 変更: `HistoryHub.vue`（棚卸・発注を一覧に・破棄24時間と元に戻す〔親の restoreAndResume〕・削除した業務のタブと元に戻す）、`KindTag.vue`（新・色のタグ）、`RecordRow.vue`（`tagged`）、`DoneHistory.vue`（タグ）、
  `SessionListPage.vue`（履歴へ破棄の一覧と残り時間を渡す・開いたら読み直す）、`useTasks`（`deletedTasks`・`canRestoreTask`・`restoreTask`・30日）、Worker `taskWrite`（restore を明示した書き込みだけ削除を取り消す・作った人と管理者・30日）
- docs: `decisions.md` D-049、`spec.md` F-09
- test: App `SessionListPage.home.test.js`（履歴の4タブ・タグ・削除した業務を戻す）、Worker `taskRestore.test.js`（3）
- 検証: `cd app && npm test` 257 files・2361 pass ／ `cd worker && npm test` 61 files・794 pass ／ `npm run build` OK ／ `cd e2e && npx playwright test` 27 passed ／ 実ブラウザで履歴を目視
- 残件: 棚卸の行の題「棚卸 完了」はタグと重なる（UI-006 で）。在庫のアイコンはどこのものか User に確認待ち
