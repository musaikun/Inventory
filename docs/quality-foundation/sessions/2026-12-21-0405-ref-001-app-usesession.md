# 2026-12-21 — REF-001 App 35回目: useSession を分ける

- version: 0.295.50 → **0.295.51**
- task: REF-001

User: 「useSession を分けよう」
- 方針: 完了の流れ（世代・合流・確定・active を書かない条件）は芯なので動かさない。意味のまとまった2つだけを外へ出す
- テスト（先に・旧コードで通る）: `useSession.parts.test.js` 7本（429 は結果不明・画面に出す内訳の文・サーバーが再試行しないと返した 5xx・
  intent の段階 sending → confirmed と結果・別セッションの intent は消す・壊れた intent は読まない・書けない端末では送らない）。
  わざと壊した16件のうち、今までのテストは11件、足した後は16件すべてを見つける
- 分割: `useSession.js` 558 → 497（大きなファイルの記録から外れた）。intent を端末に残す（書く・消す・読み直す・持つ、版と段階）を
  `composables/completionIntent.ts`、失敗の読み分け（断定できる失敗か・画面に出す内訳）を `services/completionFailure.ts` へ。
  新しいファイルは TS で、受け取る失敗は `isRecord` で絞る。`useSession.js` は JS のまま
- 移した先でもう一度壊して 20 中 20 を見つける。画面は変わらないので撮り比べはしていない
- 検証: `test:gate`（2,013）・typecheck・eslint・build・check-structure・check-rules・check-docs-links・E2E（72 通過）。
  `test:ui` は 1,440 中 1 件落ちる（`swipeSurfaces.test.js` の `AxisAssignFocus.vue` の `.af-list`。取込のセッションから。担当外）
- 次: 分割の残りは JournalPage・useTasks・SessionListPage
