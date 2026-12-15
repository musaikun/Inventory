# 2026-12-13 — CODE-02: .ts の未使用の変数の数え方

- version: 0.286.48 → **0.286.49**
- task: HEALTH-001（TS-001 段階1 で見つけた）

User: TS-001 段階1 で CODE-02 が 1025 → 1027 になった件。`.ts` を typescript-eslint の規則で数える案を承認（2026-12-13）
- 原因: 本体の `no-unused-vars` が TS の型の中の引数名（taskRights の `DayOf`・wsMessage の `MsgSocket.send`）を数える誤検知
- 変更: `scripts/health/lintWarnings.mjs` で `.ts` だけ `@typescript-eslint/no-unused-vars` に替えた。`docs/health-assessment.md` に書いた。基準値は変えない
- 検証: 測り直して 1025（shared 0）。わざと入れた未使用の変数・引数は数え、型の引数名は数えない。`node --test scripts/health/*.test.mjs e2e/scripts/*.test.mjs` 106 件・check-docs-links・check-rules・check-structure
- 次の一手: TS-001 段階2（Worker）
