# 2026-12-05 — 使っていないコード・CSS・画像の整理（続き）

- version: 0.272.0 → **0.272.1**

User: 使われていない機能・部品・モック・文章・設定を洗い出して整理（調査のあと「消してよい」と確認済み）。
v0.271.0（`2026-12-05-0845-cleanup-dead-code.md`）で消えた分の残りを、参照ゼロを確かめてから消した。

- 消したファイル: `utils/itemExport.js`（AppMenu 削除で孤立）、`utils/riveRuntime.js`（Rive 削除で孤立。消えた `@rive-app/webgl2` を import していた）、
  誤ってコミットされた画面写真 `w1.png`・`w2.png`（ルートと `app/` の2組・旧名タナオロ）
- 依存: app の `jsqr`（どこからも import なし）
- 使われていない関数・定数: `usePdfImporter.downloadItemTemplate`（呼ぶボタンなし）と不要になった `xlsx` import、`useHints` の `SNOOZE_DAYS`、
  `storageKeys.journalHours`（行末に残っていた説明も）、Worker の `itemId`（`ensureItemIds`・`renameItemId`）・`ownerHandler.getOwnerName`・
  `pushPlan`（通知の選択肢 `NOTIFY_*`・`ORDER_LEAD_OPTIONS`・`GAP_MIN/MAX`・`parsePrefs`。選択は 2026-10-16 に廃止済み）・`validate.assertParamBudget`
  - D1 の上限を書いた `constants.js` の `D1_*` は、公式の値を残す目的の定数なので残した
- 画面の中の未使用: App（`myAuditCount`・`broadcastConflictNotify`）、SettingsModal（`downloadCSV`・`onDownloadTemplate`・`addItem`・`exportConfigCSV`）、
  JournalPage・StockPage・InventoryTable・SessionListPage・SyncModal・HistoryHub・RowMapperModal・ItemImportPreviewModal・JournalMonth の未使用 import・変数
- CSS: どこにも出てこないクラスのルール 192 セレクタ（style.css 35、MasterManagePage 43、DataPort 31、StaffPage 20 ほか）と、それでだけ使っていた `@keyframes room-cta-in`・`slideUp`。
  Transition 名・`'k-' + x` のように組み立てるクラス・`:deep()`・1語のクラスは全ファイルで確かめてから外した
- 文章: 設定の「推奨フォーマット」と取込確認の「品目を出力」「Excelテンプレート」（どちらも無いボタン）を、今の入口「データの書き出し › 品目」に直した
- 検証（`b7741e1` の上に rebase 後）: `cd app && npm run build` OK。`cd worker && npx vitest run --maxWorkers=4` 74 files / 867 passed。
  `cd app && npx vitest run --maxWorkers=4` は 2327 passed / 2 failed + `App.complete.test.js` が hook timeout。落ちた3 file は
  `--testTimeout=30000 --hookTimeout=60000` で単独に回すと全部通る（92 passed）＝端末の負荷による timeout で、変更とは無関係。
  E2E と `node scripts/check-docs-links.mjs` はローカル未実行（後者は Windows だとパスを `C:\C:\…` にして落ちる。develop push 時に CI が回す）
- rebase 中に v0.272.0（戻るの履歴）が入った。そちらで生まれた未使用 import（`useLayerWhile`・`onUnmounted` が十数 file、App の `showOrderSchedule`・`showMenu`）は作業中の別セッションの範囲なので触っていない
- 残件（User 判断）: 申し送りの D1 table `handoffs`・`item_par_levels`（読み書きなし）、`docs/mocks/`（約24MB）・`prototypes/`・`docs/screen-flow.html`、
  `landing/` と `app/public/` の規約ページの二重持ち、UI-005（Rive 前提の行。CSP の `wasm-unsafe-eval` は pdf.js も使うので外さない）、
  Worker の `web-push` を devDependencies へ（npm 11 で lockfile を作り直すと他OS向け esbuild の項目が落ちるため今回は見送り）
