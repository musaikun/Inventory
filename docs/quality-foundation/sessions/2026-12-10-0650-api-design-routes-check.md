# 2026-12-10 06:50 Worker の経路が api-design に全部載っているかを検査する（v0.284.33）

- 依頼（User）: 文書運用の診断の改善案「4番目も続けて実装して」
- なぜ: 新しい経路を api-design に載せるのは feature-checklist §5 の人の注意だけだった

## 変更

- `scripts/check-docs-links.mjs`: `worker/src/index.js` の経路（`check-api-contract.mjs` の `extractWorkerRoutes` を使う）が、`docs/api-design.md` の `` `METHOD /path` `` に全部あるか。`:code`・`{id}` などの動く段は * として比べる。無ければ落ちる（CI の docs 検査・develop の関門）。経路を1件も読めないときも落ちる
- 初回で1件: `/store/*/push/test` が api-design では「`POST …/push/test`」と略されていた → 経路を書き下した
- AGENTS.md（コミット前の検証）・`docs/ci-cd.md`・`feature-checklist.md` §5 に1行ずつ

## 検証

- 略した書き方に戻すと「Worker の経路 /store/*/push/test が載っていない」で落ち、直すと通る（経路 64件）
- `node scripts/check-docs-links.mjs` OK・`node scripts/check-api-contract.mjs` OK・`node scripts/status.mjs --check` OK・`cd app && npm run build`

## 残件

- 見るのは経路の形だけ（method・認可の区分は見ない）
