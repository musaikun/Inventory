# 2026-12-14 07:02 REF-001 App 側 2回目: useConfig の品目の編集・非表示・辞書

- 依頼: REF-001 の App 側を続ける
- 変更: `configItemEdit.ts`（品目の編集・変更を戻す）・`configTypes.ts`（品目リストの型）・`configHidden.ts`（隠す・戻す・候補）・`configDictionary.ts`（覚えた呼び名・マスター辞書）。
  useConfig.js 1,331 → 812 行。使われていなかったマスター辞書の操作5つは消した。先にテストの無かった操作を2つのテストで留めた（移す前のコードでも通る）
- 検証: `test:gate`（1,786）・`test:ui`（862）・typecheck・check-structure・画面の E2E 全部（72）
- version: 0.286.79
- 次: useConfig の残り（取込・リスト全体の操作・読み込みと保存）を移して 500 行以下にし、TS へ改名。BUG-003（App の品目の ID）は未割当
