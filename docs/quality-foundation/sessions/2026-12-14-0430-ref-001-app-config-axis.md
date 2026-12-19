# 2026-12-14 04:30 REF-001 App 側 1回目: useConfig の軸の操作を configAxis.ts へ

- 依頼: User「たのんだ」（REF-001 の App 側を進める）
- 変更: App のコメントの古い名前 `worker/src/constants.js` → `constants.ts`（5か所）。
  `useConfig.axisLayout.test`（テストの無かった軸の操作4つの今の動き）→ 並び替え（軸）と導線の操作を `composables/configAxis.ts` へ（useConfig.js 1,726 → 1,331 行）
- 検証: わざと入れた型の誤りを typecheck が止める。`test:gate`（1,779）・軸に当たる画面のテスト（326）・typecheck・check-structure・画面の E2E 全部（72）
- version: 0.286.77
- 次: useConfig の残り（品目の編集・取込・マスター辞書・非表示）。品目リスト全体の型（config の形）を先に決める
