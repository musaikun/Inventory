# CLOCK-001 — 時計をサーバーに合わせる

状態・優先度・担当は `task-list.md` が正。判断は D-055、仕様は `docs/sync-spec.md` の「時計」。

## 依頼（User 2026-12-03）

「外部の時計に合わせられないか？…世界時計とか」「（チェック表・発注も）先ほどの時計と同様」。

## やったこと

- Worker: 全応答に `X-Server-Time`（CORS で expose）。`clampClientMs`・`clampClientIso`（1分より先の未来は今）
- 在庫の控え（`store_inventory`）: 端末の時刻を丸めて重ねる（前に入った未来の値も）。読んだ版のままのときだけ書く（4回・409 `inventory_busy`）
- ルーム（RoomDO）: ホストの送る在庫・発注・再カウント・備考の時刻を丸める
- チェック表: 順番はサーバーの時刻（`serverUpdatedAt`）。`baseUpdatedAt` が違えば上書きせず今の表（`conflict`）。消した時刻もサーバー。書くときも版を見る
- 発注・入出庫の `saved_at`: 未来すぎる端末の時刻は今
- 端末: `utils/clock.js`（ずれの見積もり・`serverNow`・`serverIso`）、`apiFetch` で毎回見積もる。在庫・入出庫・発注・業務・チェック表・申し送り・お気に入り・設定・履歴の時刻と `localDateKey` をずれを直した時刻に
- チェック表の保存で他の人が先に直していたら、今の内容にして「もう一度直してください」と知らせる

## 検証

- worker vitest 全件（clock.test.js・checklistHandler.test.js の追加分）
- app build・vitest 全件（utils/clock.test.js）
- e2e core（tests/core/clock.spec.js）

## 残り

- 本番の Worker の反映まで、端末のずれは0のまま（古い Worker はヘッダを付けない）。それでも今までと同じに動く
- 端末の時計が大きくずれていることを画面で知らせるのは、まだしていない（直した時刻で動くので必須ではない）
