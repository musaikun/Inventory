# 参加者の非表示の申請を取り除く（v0.270.1）

- User の依頼: 使われなくなった非表示の申請（ゲスト → まとめ役）のコードを消す（D-067 で廃止済み）
- 変更: `App.vue` の受け口・承認/拒否・申請中バナー・CSS、`useSync.js` の `item_hide_*` の送受信と `pendingHideRequests`、`RoomDO.js` の中継と `_itemHideRequests`、`RoomDO.hideRequest.test.js` を削除。`sync-spec.md` に廃止を記載
- 互換: 古い版の端末が `item_hide_request` を送っても、参加済みなら DO は黙って捨てる（switch に default なし）。古い端末は「申請中」のまま残るだけで state は壊れない。Worker は本番適用（User の手動ボタン）まで旧動作
- 検証: worker vitest 75 files / 870 passed、app vitest 268 / 2415 passed、build OK、docs検査 OK、E2E 56 passed
- 残件: 本番 Worker への反映は User の production-backend ボタン
