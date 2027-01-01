# 同じ日に同じ文面のやることを足すときの確かめを戻す

- task: HEALTH-001（CODE-04 の初回の測定で見つけた）
- version: 0.333.2 → **0.333.3**

- User「確かめを戻そう」（残りかすの測定で、`findSameTask` がテストだけに残っていると分かった）
- 原因: d1ba2b7f（2026-12-24・定期の拡張などの一括の変更）で、業務を追加の呼び出しが外れ、テストも「確認を挟まず追加する」に書き換わっていた。`sync-spec.md`・D-053（SYNC-1）は確かめる、のまま
- 変更: `useTaskSubmit.ts` の1回きりのやること（今日・予定・期限・いつか）を足す前に `_okIfSame` で訊く（「「◯◯」はもうあります」→ それでも足す／やめる）。イベント・繰り返し・日付へのコピーは前と同じく訊かない。テストは d1ba2b7f の前の形に戻した。CODE-04 の基準値 testOnlyExports 1 → 0
- 検証: `node scripts/verify.mjs` 全部通った。`npx vitest run TaskAddSheet useTaskSubmit QuickTask useTasks` 101 件通過。実機は未確認
