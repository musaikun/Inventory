# 2026-12-10 — DOC-006 ⑥: ci-cd・web-release-readiness・test-cases・standards/testing をコードと照合

- version: 0.284.21 → **0.284.22**
- task: DOC-006（進行中）

## ci-cd.md（325 → 136 行）
- workflow 7本を1つの表にまとめた（いつ動くか・何をするか・どこへ出すか）。Pro Review は手動ではなく develop への push で動く、と直した
- 「Web production release（未完成）」の 2026-08-04 の表（CORS が任意の Origin を反射する、E2E が無い、D1 は 0018 まで）、
  初回のセットアップ、古い run の記録を消した。今の正本は web-release-readiness
- env の非対称の事故は lessons.md へ1行で移した

## web-release-readiness.md（191 → 141 行）
- 先頭に今の位置づけを書いた: gate は後回し（D-027）。develop と本番の Worker・D1 はもう実際に使っている（D-069）。登録は止めている（D-056）
- WEB-02 〜 05・08・09 を今の事実に直した。許可 Origin 3つと health-check、legal の 308 ループは repository で解消（2026-10-05）、
  Production Backend で 0053 まで適用、`/store/create` は廃止、OPS-001、関門の E2E
- 公開手順の 0009〜0018 の個別手順（済み）を、Production Backend の preflight → apply にまとめた。
  0015・0016 より前のデータへの 409 の表は残した

## test-cases.md
- 自動テストとの境界を今の関門（test:gate・E2E core＋smoke）に。対応表に e2e/tests/core と smoke を足した
- L-01 のライブ更新を StoreFeedDO の知らせに直した（つながらないときは5秒ごと）
- 結果表の後ろに置かれていた U-22 を前へ移し、結果表に P-01・U-22 を足した
- 各ケース（競合の3秒・合計/自分/相手・active_room など）がコードと合うことを確かめた

## standards/testing.md
- 関門の表に docs の検査を足した（鮮度は警告だけ）。ブラウザを入れる step の8分打ち切りは re-run、を運用に足した

## 検証・次
- `node scripts/check-docs-links.mjs` OK。前の push（c90337e6）の CI を確かめてから push した
- 次: その他（account-deletion-contract・data-safety-audit・pro-review-runbook・legal）
