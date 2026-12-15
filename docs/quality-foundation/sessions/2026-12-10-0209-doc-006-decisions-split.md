# 2026-12-10 — DOC-006: 判断を1件1ファイル・task-list を軽く・lessons.md

- version: 0.284.16 → **0.284.17**
- task: DOC-006（進行中）

- 判断 71件を `docs/quality-foundation/decisions/D-0xx.md` に分けた（先頭プロパティ summary・status: 記録・decision・date）。
  `decisions.md` は ID・題・状態・日付の索引（949行 → 89行）。`decisions.md#d-0xx…` へのリンク 12か所を各ファイルへ付け替え
- task-list: 完了の行 20件・「完了」節・「変更履歴」節を消した（284行 → 96行）。詳細は tasks/・セッション記録・git の履歴
- `docs/lessons.md`（新規）: 事故・ハマりどころを1件1行。消す前にここへ移す決まりを AGENTS.md に
- AGENTS.md: 判断は `decisions/D-0xx.md` を直接開く。段階1は AGENTS.md ＋ `node scripts/status.mjs`（約660行 → 約340行）
- 検証: `node scripts/check-docs-links.mjs`（266 files）、`node scripts/status.mjs`
- 残件: ⑥古い候補の文書を順に見直す（status の「古い候補」）
