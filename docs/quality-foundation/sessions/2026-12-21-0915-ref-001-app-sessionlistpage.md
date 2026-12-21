# 2026-12-21 — REF-001 App 37回目: SessionListPage を分ける

- version: 0.295.57 → **0.295.58**
- task: REF-001

User: 「SessionListPage を分ける」
- 先にテスト: `SessionListPage.sub.test.js`（12）。業務・品目・在庫の閉じ方（消える間の印・動きを減らす設定・
  記録していない入出庫の確認・消える間にほかを開く）、途中の棚卸・発注の品目の数（手元・ルーム・一覧）、
  ホームの棚卸・発注のボタンのルームの状態。移す部分の変異は 5/18 → 16/18（残る2つは届かない守り）
- 分けた（`SessionListPage.vue` 508 → 443。大きなファイルの記録から外れた）:
  - `components/HomeSub.vue`（TS）: 重なる画面の枠（‹ ホーム・題・右へ消える）。`.sub` の CSS も移した（中身の伸び方は `:slotted`）
  - `composables/useHomeTabs.ts`: 行き来と閉じ方
  - `services/homeSessions.ts`: 品目の数・ルームの状態（`isRecord` で絞る）・前回の棚卸の日
- 移したコードの変異: 20/20。画面: `npm run shots` の 03（品目・在庫）・05（業務）を前後で撮り、画素まで同じ
- 検証: SessionListPage のテスト（58）・`test:gate`（2,013）・`test:ui`（失敗は取込のセッションの AxisAssignFocus の1件だけ）・
  typecheck・build・check-structure・check-rules・check-docs-links・E2E（72 通過）
- 次: 大きなファイルの残りは useTasks（514）だけ
