# 2026-12-21 — REF-001 App 39回目: services・utils に残した JS を TS へ

- version: VERSION
- task: REF-001

User: 「先にできるところに着手して」（composables は別のセッションが作業中なので触らない）
- TS にした（1ファイル1 commit・改名と型を同じ commit。呼ぶ側の import は `./foo.js` のまま）:
  - utils: `clock`・`localDate`・`scrollAnim`・`itemMatcher`・`storageKeys`
  - services: `autoTasks`・`demandFactors`・`journalRecords`・`checklistSchedule`・`dayTimeline`
- 外から来る値（端末の記録・設定）は `unknown` で受けて `isRecord` と配列の確かめで読む。変わるのは壊れた値のときだけ
  （itemMatcher: 文字でない品目名・配列でないマスター辞書の値を飛ばす／journalRecords: 明細に品目の配列が無ければ0品目／
  checklistSchedule: 回の時刻は文字だけ）。autoTasks は同じ直しの2か所を `_fix` にまとめた
- 文書の参照（AGENTS.md の主要ファイル・spec・feature-checklist・sync-spec・order-history-import-design・bugPatterns）も直した。
  spec の業務・在庫の重なる画面の置き場所が前の回（a356cc02）のまま古かったので直した
- これで services・utils に JS は無い（App 側に残した11件のうち `sessionDay` は前から TS。残りの10件をこの回で移した）
- 検証: `test:gate`（2,024）・`test:ui`（1,452 全部通過）・app と worker の typecheck・build・check-structure・check-rules・check-docs-links・E2E（E2ERESULT）
- 次: TS でない製品コードは 119件（components の `lang="ts"` の無い画面が大半）。composables は別のセッションの作業が済んでから
