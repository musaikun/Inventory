# 2026-12-06 — 設定の「店名」「オーナーの名前」で戻るがホームへ行く

- version: 0.272.9（patch）
- User 報告: 設定 → 項目を開く → 戻る で、とどまるものがある。もう一度戻るとホームまで行く

## 原因

- 店名・オーナーの名前は設定の中でその場に入力欄が開くだけで、戻るの層（nav.js）に積んでいなかった。
  Android では1回目の戻るがキーボードを閉じるだけ（とどまって見える）、2回目で設定ごと閉じてホームへ
- ほかの項目は、Android の読み飛ばし（操作なしで足した履歴の手前を飛ばす）をページ内で模擬した Playwright でも、1回の戻るで設定に戻ることを確かめた

## 変更

- `SettingsList.vue`: 直している間を `useLayerWhile` で層に積む（戻る＝やめる）
- E2E `back-button.spec.js` に「設定 → 店名を直す → 戻る は設定のまま」

## 検証

- `cd app && npx vitest run` 266 files / 2371 passed・`npm run build` OK・docs検査 OK
- `cd e2e && npx playwright test tests/back-button.spec.js -g 店名 --trace off` 1 passed
