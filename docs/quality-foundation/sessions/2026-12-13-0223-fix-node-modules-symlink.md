# 2026-12-13 — develop に入った node_modules のシンボリックリンクを消す

- version: 0.286.23 → **0.286.24**
- task: TS-001

原因: 155a94e（段階0b の結果の記録）で、一時的な git worktree に置いた `app/node_modules`・`worker/node_modules` のシンボリックリンクを `git add -A` で入れた。`.gitignore` の `node_modules/` はリンクを外さない
- 変更: 2つを索引から外し、`.gitignore` に `node_modules` を足した。lessons に1行
- 検証: `git ls-files | grep node_modules` が0件・check-docs-links・check-rules
