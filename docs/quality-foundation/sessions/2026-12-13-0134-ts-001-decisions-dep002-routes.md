# 2026-12-13 — TS-001: DEP-002 を入れる・経路の表は段階2（User の決定を記録）

- version: 0.286.18 → **0.286.19**
- task: TS-001

User: DEP-002 は入れる。§16-9（Worker の経路を表にするリファクタリング）は段階2 に入れる
- `docs/ts-migration-plan.md`: §3 の User の決定・§5 段階2 の中身・§16-8・§16-9 を更新（§16-9 の数値 80・20・4・5 は未決のまま）
- DEP-002 は User の手元（Windows）の作業ツリーに staged のままで、リポジトリのどの branch・履歴にも無い（`git log --all -S DEP-002` で確かめた）。クラウドのセッションからは入れられない
- 検証: check-docs-links・check-rules
- 残件: 手元で DEP-002 を commit・push する（User か手元の agent）。入ったら段階0b を、その版を基準に branch で始める
