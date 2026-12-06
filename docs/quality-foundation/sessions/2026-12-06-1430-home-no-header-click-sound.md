# 2026-12-06 — ホームの「残り n件」の見出しをやめる・済んだ音を「カチッ」に

- version: 0.274.3（patch・origin は 0.274.2）
- User 依頼:
  - 済んだときの音は click（「カチッ」）に（pop・click・tick を WAV で聴き比べて選んだ）
  - 今日のやることの件数の見出しと進み具合の輪は要らない（一覧が同じ画面にある）
  - 「ぜんぶ終わりました」の文字と、全部済んだときの演出も要らない

## 変更

- `HomeTop.vue`: 上の見出し（輪・残り n件・次 HH:MM）と、全部済んだときの光の粒・輪の光り・音を消した。
  使わなくなった数え方（`buildDayTimeline` の輪）も消した。今日のやることが無いときは「今日のやることはありません」
- `utils/doneSound.js`: 既定を click に。全部済んだときの2回目をやめた。`useDoneFx.js` の `playDone` も引数なしに
- `SessionListPage.home.test.js`: 見出しが無いことを確かめる形に
- docs: spec（ホーム）、decisions D-070

## 検証

- `cd app && npx eslint src` OK・`npx vitest run` 2352 中 1 件が消した輪の「0/2」を見ていたので外し、そのファイル 25 passed・`npm run build` OK・docs検査 OK。E2E は見出しを見ていないので CI に任せる

## 残件

- ヘッダーのモック（A〜L）は採らなかった
