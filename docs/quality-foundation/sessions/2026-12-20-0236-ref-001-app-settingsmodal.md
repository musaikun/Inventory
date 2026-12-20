# 2026-12-20 02:36 REF-001 App 側 20回目: SettingsModal を分ける（lang="ts" まで）

- 依頼: User「SettingsModal を分けよう」。取込の部品（ImportMapper・ItemImportPreviewModal・PdfImporterModal・PdfGridSetup）は他のセッションへ任せうるので触らない。直近3日、それらと App.vue に他の commit は無かった
- テスト（6d3c790）: `SettingsModal.sections.test`（どの項目を出すか・題・端末名・天気・操作の説明・表示のリセット・アプリ情報・利用状況の共有・規約・アカウント・ゲスト・復元・保留中のファイル・PDF の画面との受け渡し・表へ戻る）と `SettingsModal.result.test`（確認画面を受け口だけにして、結果の知らせの全項目・無料プランの上限・確認画面へ渡すもの・書き出した品目リストの直行・大きすぎる Excel・確認画面から列指定へ・読み方の保存）。移す前のコードで通る。42 の変異のうち 40 が落ちる。残る2つは画面から届かない守り（PDF でない列指定には戻るボタンが出ない・列指定は必ず見出しの行を数で返す）
- 移した（2dee695）: 各種設定の項目を `SettingsGeneral.vue`、推奨フォーマットの説明を `ImportFormatHelp.vue`、取込の流れの状態と受け渡しを `composables/useSettingsImport.ts`、項目の出し分けと題を `utils/settingsSections.ts` へ。CSS も一緒に。前後で4場面を撮り比べ、違いは乱数の端末IDだけ。play-reviewer-guide・data-safety-audit の参照先を SettingsGeneral へ
- 型（b24beea）: SettingsModal を `lang="ts"` に。取込の部品（JS・既定 null）へ渡す null は undefined にして既定に任せた（動きは同じ）
- 直し（b1b7e43）: 規約への導線のテスト（legalPages.test）がソースを読むファイルを SettingsGeneral へ。移したときに見落とした。ソースを読むテストは grep で探してから移す
- 結果: SettingsModal.vue 1,079 → 380 行（SettingsGeneral 374・ImportFormatHelp 132・useSettingsImport 335）
- 検証: `test:gate`（1,891）・`test:ui`（988）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・画面の E2E 全部（72）
- version: 0.295.15
- 次: ConfirmModal（1,006）、そのあと 500〜800 行の画面
