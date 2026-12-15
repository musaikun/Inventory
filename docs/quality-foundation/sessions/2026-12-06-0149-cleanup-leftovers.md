# 2026-12-06 — 掃除（未使用の import・テストだけの関数・通知設定の名残・archive_key・端末のキー・古い文書）

- version: 0.272.9 → **0.272.10**

User: 古いコード・文書・機能・API・コンポーネント・DB、重複の洗い出し → 「掃除→共通化の順で」。この記録は掃除の分。

- 洗い出しの結果（develop `8d497eb`）: 使われていないファイル・API・同期の種類は無し。DB の未使用列は `sessions.archive_key` だけ。
  重複の主なものはアプリと Worker の写し（`configPatch`・`permissions`・`taskRights`・`itemId`・`ledgerHash`）→ 次の共通化で扱う
- 未使用の import: v0.272.0 で残った `useLayerWhile`・`onUnmounted`（13 file）、App の `showOrderSchedule`（import）・`showMenu`、
  `HistoryCalendarPage` の使わない `props`
- テストだけが使っていた関数 22 個と、そのテスト: `useTasks`（`doneTaskGroups`・`doneLateness`・`openTaskDates`・`todayOpenCount`）、
  `checklistSchedule`（`weekMarks`・`currentSlot`・`upcoming`）、`orderScheduleUtil`（`todayOrderContext`・`schedulesTodayContext`・`scheduleRows`）、
  `renameRecipe`・`matchImportRows`・`stepFor`・`unresolvedConflicts`・`suggestReorderPoints`・`monthEndLabelFor`・`isDeliveryImportCSV`・
  `annotateDuplicates`・`pdfPagesToCsv`・`detectSectionCount`（と `NAME_HEADER_RE`）・`remainingItemSlots`・`isResultCSV`、以前から使っていない `pdfGrid._dist`
  - 他の動きも確かめているテストは、その行だけ外した（`openTaskDates` は `openTaskCounts` で確かめ直し、`pdfPagesToCsv` は `rowsToCsv(pdfPagesToRows())` に）
  - テスト用の口（`clearBusy`・`isBusy`・`setFreeLimitsEnforced`・`openLayerKeys`・`itemNotesState`）は残した
- 通知の設定の名残（2026-10-16 に設定はやめていた）: アプリは `prefs` を送らない（`usePush`・`notifyPrefs` の `DEFAULT_PREFS` を削除）。
  Worker は `prefs_json` を書かない・読まない。`PUT /push/prefs` は「この端末が誰のものか」を揃えるだけ（`savePushOwner`。道の名前は以前の端末のため昔のまま）。
  `pushPlan.normalizePrefs(_src, hour)` → `prefsFor(hour)`
- migration 0050: `sessions.archive_key` を消す（どの版の Worker も触らないので、適用は Worker の前でも後でもよい）。
  `scripts/migrate.sh` に列が残っているときだけ当てる `apply_if_column_present` を足した
- 端末のキー: App・usePush・appMode・analytics・StockPage・AuthPage・StaffJoinPage に直接書いていた 11 個を `storageKeys.js` へ（値は昔のまま）
- 文書: `spec.md`（F-16 申し送り・F-17 通知・push_sent の行）、`api-design.md`（日誌・通知の節、`/push/prefs`）、`db-design-v2.md`（archive_key）、
  `sync-spec.md`、`project-status.md`（migration の番号）
- 検証（`4d5da03` の上に rebase 前）:
  - `cd app && npm run build` OK
  - `cd worker && npx vitest run --maxWorkers=4` 74 files / 867 passed
  - `cd app && npx vitest run --maxWorkers=4 --testTimeout=30000 --hookTimeout=60000` 2345 passed / 2 failed（`JournalPage.test.js`）。
    同じ file は変更前の develop でも回すたびに落ちるテストが変わる（develop 1回目 1 failed・2回目 pass、この branch 2回とも pass）＝日付・時間に依る既存の不安定さ
  - `node scripts/check-docs-links.mjs`（Windows でパスと CRLF を直した写し）OK
  - E2E は未実行（Windows で起動できない）。develop push の CI で確かめる
- 残件:
  - **本番 D1 へ 0050 の適用（User）**
  - `push_subscriptions.prefs_json` の列を消す migration は、この Worker が本番に出てから（今の本番 Worker はまだ読み書きしている）
  - `JournalPage.test.js` の不安定さ（日付・時間依存）
  - 次: アプリと Worker の写しを `shared/` の1か所へ
