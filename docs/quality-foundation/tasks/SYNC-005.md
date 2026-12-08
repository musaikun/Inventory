# SYNC-005 — オフラインから戻ったときの判定を、時計でなく版で

- 依頼: User「1と2をタスクにして直して」（2026-12-08。指摘の 2「時計を信用している」）
- 関係: CLOCK-001（端末の時計のずれを直す）・`docs/sync-spec.md`「在庫マージ」

## 不具合（見つかったもの）

- 再接続のマージで、品目の `updatedAt` は**ずれを直した時計**（`serverNow`・CLOCK-001）なのに、切れた時刻 `_disconnectedAt` だけ**端末の `Date.now()`** だった。
  端末の時計が進んでいると、オフラインで入れた数が「切れる前の変更」に見え、サーバーの古い値で黙って上書きされる
- 相手が変えたかを、サーバーの時刻と端末の切れた時刻で比べていた（時計が違う）

## 変更

- RoomDO: 在庫を変えるたび（`update`・`remove`・新しい `session_start`）に版 `rev` を1つ進め、品目に持たせる。
  `joined`・`session_started` に今の版、`update`・`remove` に版、送った本人には `{ type: 'rev', rev }`
- `useSync.js`: 最後に見た版 `_lastRev`。切れたとき（`_markDisconnected`）に、切れた版 `_discRev` と、`serverNow()` の切れた時刻 `_discAt` を覚える。
  `resolveOfflineItem(local, server, disc, discRev)`: 相手の変更 = `server.rev > discRev`、自分の変更 = `local.updatedAt > disc`（同じ時計）。
  版が分からないとき（再読み込み直後・古い Worker・版の無い品目）は従来どおり時刻で比べる
- docs: sync-spec「lifecycle・再接続」「メッセージフロー」「在庫マージ」

## 検証（2026-12-08）

- app vitest 2370 passed（`useSync.offlineMerge.test.js` に版で見る3件）、build OK
- worker vitest 883 passed（`roomAuditD1.sqlite.test.js` の版）
- e2e 全件 66 passed（reconnect・host-reconnect-conflict・room-sync・conflict-choices を含む）

## 本番

- Worker を出すまでは `rev` が届かないので、端末は時刻で比べる（切れた時刻は serverNow に揃ったので、時計のずれの不具合はこちらだけで直る）

## 残り

- 送った更新が届いたかの確認（ack）と、送り直しの冪等（メッセージの id）は未対応。`rev` の返事は届いた版を知らせるだけで、届かなかった更新を送り直す仕組みではない
- 在庫を1つのキー（`inventory`）に持っている。品目が非常に多い店での大きさは未計測
