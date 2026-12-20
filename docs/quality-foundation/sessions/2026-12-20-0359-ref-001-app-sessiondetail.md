# 2026-12-20 03:59 REF-001 App 側 22回目: 棚卸の詳細画面（SessionDetailPage）を分ける

- 依頼: User「SessionDetailPage を分けよう」
- テスト（b3f069a）: `SessionDetailPage.panels.test`（続きから再開できる期間: 3日・切り上げ・恒久ロック・あとの棚卸・同じ棚卸と前の棚卸は数えない・再開できない人／共有のコピーと印の戻り・端末の共有・LINE／3枚の払いと無い面を飛ばす・帯の位置・引いている間のずれ／所要時間の書き方／CSV の BOM・ファイル名・URL の片付け）。移す前のコードで通る。28 の変異のうち 26 が落ちる。残る2つはメールの遷移が jsdom で見えないものと、空の色付けが null と同じになる等価なもの
- 移した（c15cc94）: 共有パネルを `ResultSharePanel.vue`、参加者別を `ParticipantList.vue`、3枚のタブの払いを `composables/useDetailTabs.ts`、再開できる期間を `composables/useCorrectionWindow.ts` へ。CSS も一緒に。前後を5場面撮り比べてピクセルまで同じ
- 型: 本体の `lang="ts"` は見送った。`services/snapshotView.js` などが JS のままで、InventoryTable へ渡す設定や品目の型が合わない（8件）。先にそちらを TS にしてから
- 結果: SessionDetailPage.vue 822 → 463 行（500 を切り、大きなファイルの記録から外れた）
- 検証: `test:gate`（1,891）・`test:ui`（1,063）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・画面の E2E 全部（72）
- version: 0.295.20
- 次: 本体を TS にするなら `services/snapshotView.js` から。分割の残りは HomeTop・SessionListPage・ManagerDashboard・ChatModal・SyncModal・StockPage など
