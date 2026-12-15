# 2026-12-03 ホームのメニューの「在庫」のアイコンを線のアイコンに（v0.241.1）

- User: ホームのメニューの在庫のアイコンが最初から濃い紺色で、何かの途中に見える。他と同じ線のアイコンに
- 原因: 以前の下のタブだった印（`big`）で、棚卸が途中のとき（`run`）と同じ塗りになっていた
- 変更: `HomeTop.vue`（在庫の `big` と、その塗りの CSS を外した）
- 検証: `cd app && npx vitest run src/components/SessionListPage.home src/components/HomeTop` 31 pass ／ `npm run build` OK
