# 棚卸の入力が消える3件を直す

- version: 0.327.6 → **0.327.7**（画面＋Worker。**本番 Worker の反映は User**）

User「入力が消える3件を直してdevelopにpushまで進めて」（SYNC-006 の1・3・4）
- 原因: 端末は送ったら届いたとみなしていた。途絶・制限で捨てられた分と、再読み込みの前に直した分が分からなくなる
- 変更: `syncOutbox.ts`（返事が来るまで端末に残して送り直す）・Worker は変更の `id` を覚えて2回当てない・`id` の付いた変更は別枠の制限。ゲストは圏外で再読み込みしても外さない
- ついでに直った物・残り2件・反映前後で何が効くか → [SYNC-006](../tasks/SYNC-006.md)
- 検証: でたらめ操作の守る組を4つ足し（電波切れ・圏外・再読み込み・20件超え・行き違い）、8組とも各1800通りで崩れ0。前の Worker との組み合わせも前からの組は崩れ0。
  `e2e/tests/offline-reload.spec.js`・`room-converge.spec.js` に2件・unit（`syncOutbox.test.js`・`RoomDO.changes.test.js`）
- 残件: 本番 Worker の反映と、反映後の確認
