# 2026-12-05 02:00 業務の前後の日を上下に（D-066・v0.264.1）

## User の依頼
- 前後の日もカレンダー（月）と同じく上下で

## 変更
- `DayTimeline.vue`: 前後の日のボタンを ⌃ ⌄ に（月と同じ）。一覧を上へ払う＝次の日、下へ払う＝前の日。中がスクロールする日は端まで来てから払ったときだけ（`JournalMonth` と同じ作り）
- テスト: JournalPage に上下に払う。docs: spec.md・D-066

## 検証
- `cd app && npx vitest run` 269 files / 2423 passed、`npm run build` 成功、docs検査 OK
- E2E same-day-stocktakes・stock-ui 4件成功
