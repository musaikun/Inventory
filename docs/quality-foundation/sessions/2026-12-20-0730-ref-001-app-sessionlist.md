# 2026-12-20 — REF-001 App 25回目: SessionListPage を分ける

- version: 0.295.26 → **0.295.27**
- task: REF-001

User: SessionListPage を分けよう
- テスト: `components/SessionListPage.parts.test.js`（19件）。暗証番号の6桁化の知らせ（あとで・期限切れ・ログアウト）・できない操作の知らせ・
  開始シートの数字（前回・数える品目・要補充・今日の発注日と締切）・破棄した品目の取り置き（26時間）・設定の下（古い未完了・ログイン中・ログアウト）・
  業務の追加からチェック表の編集へ行って戻る。今のコードで通り、わざと壊すと 28 中 27 で落ちる（残る1つは、すぐ後の行で同じ動きになるもの）
- 分割: `SessionListPage.vue` 788 → 508。開始シートと破棄の確認 `SessionStartSheets.vue`（動きは `useSessionSheets.ts`）・設定の下 `SettingsAccountBlock.vue`・
  ホームの上に開く業務の画面 `HomeWorkSheets.vue`・`usePinPrompt.ts`・`useDenyNote.ts`・`useDiscardedItems.ts`・`utils/sessionDay.ts`。CSS も一緒に移した。
  使っていない `.m-card` の CSS は別の commit で消した
- 画面: `npm run shots` に開始シート（棚卸・発注）・設定の下・業務の追加の場面を手元だけ足し、分ける前と撮り比べて同じ（背景の動きと撮った時刻だけ違う）。足した場面は戻した
- まだ 500 行を超える: 発注基準の行（`orderBaseRows`）と端末の戻る（restorers）は、テストが薄いので今回は残した。本体の TS も見送り（useSessionLauncher などが JS）
- 検証: `test:gate`（1,942）・`test:ui`（1,150）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・画面の E2E 全部（72）
- 次: 分割の残りは ManagerDashboard・ChatModal・SyncModal・StockPage など
