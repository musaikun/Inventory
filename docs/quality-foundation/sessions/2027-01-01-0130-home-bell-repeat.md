# お知らせをベルへ・要確認を今日へ・「繰り返し」にそろえる

- task: UX-001
- version: 0.329.0

- User の依頼とモックの承認は [UX-01](../../ux/screens/UX-01-home.md) の末尾、言葉は [D-079](../decisions/D-079.md)
- `HomeBar.vue` を消し、`HomeNews.vue`（ベルの画面）と `HomeAlerts.vue`（要確認）に分けた。自分のみ・全員完了の行は `HomeOwnRow.vue`・`useHomeOwn.ts` にまとめ、今日と繰り返しで同じ形を使う
- 検証: `node scripts/verify.mjs`・画面のテスト・E2E（home-touch・back-button）・`npm run shots` で主な画面を目で確認
- 残り: 本番 Worker への反映（エラーの文と AI 連携の説明の言葉だけ。急がない）。実機は未確認
