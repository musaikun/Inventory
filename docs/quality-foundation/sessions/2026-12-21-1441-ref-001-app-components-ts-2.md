# 2026-12-21 — REF-001 App 41回目: 画面（components）に `lang="ts"` を付ける（2回目）

- version: 0.295.69 → **0.295.70**
- task: REF-001

User: 「はい」（画面の TS を続ける）
- TS にした画面（1ファイル1 commit）: BarcodeScanner・CandidateModal・ConnectionBanner・DeleteAccountModal・DeleteAccountPage・DesktopNav・
  FeedbackPrompts・HistoryCalendar・LandingPage・MasterManagePage・NameModal・NumPad・OnboardingGuide・SettingsList・StartupSplash・TaskRow・UpgradeModal
- **型で見つけた不具合を直した**（別の commit b4ef04e7）: バーコードの読み取りで `@zxing/browser` に無い `reset()` を呼び、
  読めたとき・閉じたときにカメラを止める処理が `TypeError` で落ちていた。`decodeFromConstraints` が返す controls で止める。
  立ち上がる前に閉じたときも、立ち上がったところで止める。テスト `BarcodeScanner.stop.test.js`（直す前は3件とも落ちるのを確かめた）。lessons に1行
- 投げられた値の文面を読む `utils/errorText.ts`（`e?.message || 既定` と同じ）を足し、画面の `e.message` を置き換えた
- 見送り: CopyDatesSheet・OrderExportSheet・ReorderSheet・SessionHeader・StockQtySheet（外からの値の絞りが多い）、ほか型の誤りが9件を超える画面
- 検証: `test:gate`（2,027）・`test:ui`（1,455）・app と worker の typecheck・build・check-structure・check-rules・check-docs-links・E2E（72 通過）
- 次: TS でない製品コードは 55件（merge のあと）。残りの画面（誤りの少ない順）。composables は別のセッションの作業が済んでから
