# 2026-12-10 04:10 status.mjs にタスクと参照の鮮度の検査を足す（v0.284.27）

- 依頼（User）: 「それで足して」（見直しのたびに状態の誤りが出てくるので、自動で拾う）
- 原因: 鮮度の検査が `covers` を持つ文書だけで、task-list の状態・tasks の作業記録は人が読むしかなかった

## 変更

- `scripts/status.mjs` に4つの検査（画面の「タスクと参照の鮮度」・`--check` の警告）
  1. 進行中なのに `tasks/<ID>.md` が30日以上動いていない
  2. task-list に行が無い作業記録（`status: 記録` は除く）
  3. 「更新待ち・デプロイ待ち・再デプロイ後」の行にある版が、もう本番 Worker に含まれる（`gh` で Production Backend の最後の apply を読み、`git merge-base --is-ancestor`）。gh が無ければ「確かめていない」と出す
  4. `RoomDO.js:64` のような行番号の参照で、指す先のコードが文書より後に変わった
- CI: `ci.yml` の docs job と `docs-to-obsidian.yml` に `actions: read` と `GH_TOKEN`
- 初回で出たものを直した: OPS-002 を `status: 記録` に（完了済み・DEP-001 が指す）、PLAY-004・PLAY-002・SEC-005 の行番号を外した（PLAY-004 は 2026-07 時点の監査と注記）
- AGENTS.md・`docs/ci-cd.md`・lessons に1行ずつ

## 検証

- `node scripts/status.mjs --check` OK、仮の文書で 3 が出る（0.284.6 → 本番に含まれる）・出ない（0.284.20）・gh 無しで「確かめていない」を確認
- `node scripts/check-docs-links.mjs` OK・`cd app && npm run build`

## 残件

- なし（CI の警告で出たら、その場で直す）
