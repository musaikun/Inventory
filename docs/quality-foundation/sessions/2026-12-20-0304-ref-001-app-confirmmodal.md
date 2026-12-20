# 2026-12-20 03:04 REF-001 App 側 21回目: 数量シート（ConfirmModal）を分ける（lang="ts" まで）

- 依頼: User「ConfirmModal を分けよう」
- テスト（5eaadf2）: `ConfirmModal.input.test`（テンキー・キーボード・足し算のボタン・単位と手入力・単位の注意の境目・確定の中身・新規・入力済みの上書き／足す・未入力に戻す・前後送りと横の払い・編集の保存・履歴の並びと名前・非表示の候補・備考・閉じたらキーの受け口を外す）。移す前のコードで通る。33 の変異のうち 30 が落ちる。残る3つは等価（⌫の境目・existing の既定 null・編集では上書き／足すの段に届かない）
- 気づいたこと（直していない）: 編集の画面で Enter を押すと「保存」ではなく数の確定（confirm）が出る。テストには今の動きとして書いた。直すかは User が決める
- 移した（687fdea）: 品目名の行とヒントのチップを `ConfirmNameBox.vue`、履歴を `ItemHistoryList.vue`、下のボタンを `ConfirmActions.vue`、単位のバッジ・一覧を `UnitSelect.vue`、編集の単価・並び替えの値を `ItemEditFields.vue`（1つの塊にした。前後送りの動きはシート直下の要素ごとにかかるため）、テンキーとキーボードを `useQtyPad.ts`、単位の選び方と注意を `useUnitPick.ts` へ。CSS も一緒に。前後を8場面撮り比べてピクセルまで同じ。前後送りの横の動きも、シート直下の要素すべてに前と同じくかかる
- 型（3961289）: `useSwipe.js` → `.ts`（払いの受け口の型。触った位置の無いタッチは何もしない。前は例外）
- 型（6026d30）: ConfirmModal を `lang="ts"` に。受け取る・返す形は `utils/qtySheetTypes.ts`
- 結果: ConfirmModal.vue 1,006 → 498 行（500 を切り、大きなファイルの記録から外れた）
- 検証: `test:gate`（1,891）・`test:ui`（1,041）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・画面の E2E 全部（72）
- version: 0.295.16
- 次: 500〜800 行の画面（SessionDetailPage・HomeTop・SessionListPage・ManagerDashboard・ChatModal・SyncModal・StockPage など）。取込の家族（AxisAssignFocus・ItemImportPreviewModal など）は他のセッションへ任せられる
