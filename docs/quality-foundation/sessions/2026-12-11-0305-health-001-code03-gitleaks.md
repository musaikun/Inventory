# 2026-12-11 03:05 — HEALTH-001 Phase 2: 不具合の型の lint（CODE-03）と gitleaks の誤検知の除外

- **依頼**: User「長期と安全性効率性を加味してあなたの推奨で」（gitleaks の誤検知の除外・CODE-03 の進め方）
- **変更**
  - `shared/dateKey.js`（`utcDateKey`・`jstDateKey`）。製品のコードの `toISOString().slice(0, 10)` 13か所を、**動きを変えずに**意図の名前へ置き換えた
    （ローカル日付に直すと本番の動きが変わるため、直さない。どれが本当に UTC でよいかは今回は判断していない）
  - `shared/bugPatterns.mjs` を app・worker・shared の lint の設定が読む（製品のコードだけ。`shared/dateKey.js` は除く）。関門の lint が no-undef に加えてこれも見る
  - CODE-03.push を測定に（3つの設定が規則を読んでいるか＋違反0）。`worker/test/dateKey.test.js`（元の書き方と同じ値）
  - `.gitleaksignore`: 誤検知1件を fingerprint で除外（基準を緩める変更。User 承認 2026-12-11）。`.gitleaksignore` と `bugPatterns.mjs` を関門の定義のファイルに足した（変えたら gate-change に知らせが来る）
  - `storeHandler.js` の `_sinceDate` を `workerUtils.js` へ（大きいファイルを増やさないため。記録を 2565行へ下げた）
- **検証**: app test:gate 1543 pass・worker 909 pass・E2E core＋smoke 39・split 2 pass・health 44 pass・gitleaks 0件（除外の後）・違反を入れると app（.js・.vue）・worker・shared で lint が止まる。build・docs・status・structure・api-contract OK
- **version**: 0.284.59
- **残件**: SEC-09.alerts の鍵（User の承認）・User の GitHub 設定（SEC-10・CICD-01 ①）。UTC の日付の13か所のうち、本当はローカル日付にすべきものの洗い出しは別タスク候補
