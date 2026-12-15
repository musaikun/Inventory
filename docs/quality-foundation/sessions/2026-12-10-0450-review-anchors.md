# 2026-12-10 04:50 貼られた文書レビュー4点の照合・見出しリンクの検査（v0.284.29）

- 依頼（User）: 文書レビューの表（4点）を貼付
- 照合（`develop@bed54bb9`）: 1〜3 と 4 の前半は、同日の DOC-006・見直しで解消済みだった（レビューは古い版を見ていた）
  - 1: ci-cd.md の冒頭は今は「develop ＝ 利用者が使う本番の画面（D-069）・Worker はボタン」で一致
  - 2: README・sync-spec・spec は 2026-12-10 照合・migration 0001〜0053
  - 3: project-status は 42行、task-list は 87行で変更履歴と session-log の参照は無い
  - 4: DOC-003 は 2026-12-10 に完了で消した
- 4 の後半は本当だった: `check-docs-links.mjs` は見出しへのリンク（`#…`）を見ていなかった → 見出しが今もあるかを見るようにした（GitHub の見出し ID の作り方・重複は -1）。今の docs の見出しリンク3件は全部通る。仮の文書で、無い見出しが検出されることを確認
- 本文の中のファイル名（`` `xxx.md` ``）をリンクにするのはしない（数百か所の書き換えになる。読者を誘導する所は今もリンク）

## 検証

- `node scripts/check-docs-links.mjs` OK・`node scripts/status.mjs --check` OK・`cd app && npm run build`
