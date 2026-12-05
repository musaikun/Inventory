# 2026-12-05 05:00 業務の2枚をつなげる・タブを新しく・並べ方の戻る（D-066・v0.266.0）

## User の依頼
- 業務の一覧とカレンダー: 一覧が上に被さるのではなく、2つがつながっていて切り替わる形に
- タブの見た目をもっとスマート・モダンに
- 並べ方だけ、シートを開いて戻るとアプリの終了の確認が出る

## 原因（並べ方）
- ホームの並べ方のシート（`HomeTop` の `sheet`）が戻るの層に積まれていなかった。同じ漏れ: 月の「ほか n件」（JournalMonth）・使い方の説明（CoachDemo）・天気の確認（WeatherAsk）・非表示の確認と非表示の一覧（InventoryTable）・振り分けのグループ設定とまだ分けていない品目（AxisAssignFocus）

## 変更
- `useEscapeKey.js` に `useLayerWhile(isOpen, close)`（開いている間だけ層に積む・Escape も）。上の8か所に使う。テスト `useLayerWhile.test.js`
- `ModeTabs.vue`（新）: 文字だけのタブ＋下を滑る短い線。progress で線が指につく。color でモードの色。ホーム・業務・品目・在庫のタブを置き換え
- `JournalPage.vue`: 一覧とカレンダーを横につながった帯（`.jp-main` の横スクロール・1枚ずつ止まる）。一覧は常に置き、隠れている側は inert。＋は1つ（一覧ではその日に・カレンダーでは今日で）。`DayTimeline` に `active`（隠れているとき戻るを受けない）。`JournalMonth` の `touch-action: pan-y` を外した（横は帯に任せる）
- `HomeTop.vue`: タブを ModeTabs に・払う途中の位置を線へ
- テスト: JournalPage（帯の位置で切り替わる・線の位置）、swipeSurfaces から `.jm`・`.jp-main` を除く
- docs: D-066・spec.md・feature-checklist

## 検証
- `cd app && npx vitest run` 270 files / 2422 passed、`npm run build` 成功
- ローカル Worker＋ブラウザ: 並べ方→戻るでシートが閉じ終了の確認は出ない／業務の帯を半分払った状態で2枚が並ぶ・線が途中／一覧で戻るとカレンダー／品目・在庫の入出庫で緑の線
- E2E 全54件成功
