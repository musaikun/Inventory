# 2026-12-22 — SEC-13: build にある github.com を「通信しない文字」として一覧に足す

- version: 0.295.79 → **0.295.80**

User: 「一覧に足して両方入れる」（2026-12-22。SEC-13 の課題 #18 と SEC-01 の修正を develop へ）
- 中身: pdfjs-dist 6.5.438 の legacy build（a838c15e）が中に持つ core-js の名札（license と source の URL）。読みに行く処理は無い
- 変更: `quality/egress-allow.json` の not_contacted に `github.com` を理由つきで足した（基準を緩める変更・User 承認）。一覧は host 単位なので、許すのは host の名前1つ
- 検証: `analyzeBuild` の SEC-13 が pass（宛先15・一覧の外0）。check-rubric・`node --test scripts/health/*.test.mjs`・check-rules・check-docs-links すべて通過
- 残件: SEC-09.alerts（secret scanning）の読み取りの鍵（User）。それまで SEC-09・G-SEC-1 の課題 #16・#17 は閉じない
