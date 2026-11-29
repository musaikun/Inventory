# 2026-11-29 — アプリのアイコンを文字ロゴに（明るい地）

- version: 0.232.0 → **0.232.1**

User: アイコンの案（https://claude.ai/artifact/2vy1dhn6ogvN2Ys7gk8znN）を見て「背景は白のやつ、さっき変えた o を輪にしてる名前だけでいこう」

- `public/icon-192.png`・`icon-512.png`（角丸・角は透明）・`icon-maskable-512.png`（四角い全面・丸く切り抜かれても収まるよう文字は幅64%）・`apple-touch-icon.png`（180・全面）を作り直した。
  明るい地（白→薄い青緑）に、文字ロゴ「pant◯ps」（Quicksand 700・2つめの o が輪）だけ。`AppWordmark.vue` と同じ字・同じ輪
- 書き出しは Chromium で HTML を撮って作った（同梱の Quicksand の woff2 を使用）。作り方の HTML は commit していない
- manifest の `background_color`（Android の起動時の地・暗い色）は変えていない

検証: `cd app && npm run build` OK ／ 4枚の大きさ・透明の有無が以前と同じことを確認（192・512 は角が透明、maskable・apple は全面）／ 目視

注意: すでにホーム画面に追加している端末は、アイコンがすぐには変わらない（Android は更新を待つか入れ直し、iPhone は追加し直し）
