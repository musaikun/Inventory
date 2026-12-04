# SYNC-001 — 店で同時に触るものの上書きを防ぎ、現場の動きをすぐ届ける（D-053）

User（2026-12-03）: ルームの外でも、スタッフ同士の競合・上書きが起きる。リアルタイムにするのは業務を絞る。業務の追加の競合も考える。

## 調べたこと（2026-12-03）
- 設定（品目・並べ方・発注点・単価など）は `PUT /store/:code/config` で丸ごと置き換え。版の確認なし。他の端末は起動時・棚卸開始時にしか読み直さない
- 業務は1件ずつ。端末の時計の `updatedAt` が新しい方で丸ごと置き換え。別の項目の同時変更で先の方が消える、古い画面からの保存で済みが取り消される（管理者）、時計の進んだ端末が勝つ
- 在席はスタッフ画面で10秒ごとの確認、業務は画面を開いたときに取りに行くだけ

## 段階
- SYNC-1a 業務: `changed`＋`base` を送り、サーバーが重ねる（`worker/src/taskPatch.js`）。返事の `task`・`conflicts`・`deleted` を端末が反映して知らせる。同じ日・同じ文面は足すときに確かめる — 2026-12-03 実装
- SYNC-1b 設定: 変えたところだけ＋版番号（migration 0041・`configPatch.js` を app/worker に同じ内容で）。`POST /config/patch`（古い Worker では 404 → 丸ごとで送り直す）— 2026-12-03 実装
- SYNC-2 店に1本の常時接続（店の DO）。業務・在庫の数・在席・連絡の「変わった」を流す。設定は流さない
  - 段1（2026-12-04 実装・User「それでたのむ」）: `StoreFeedDO`（wrangler の DO migration v2）、切符、業務・定期・チェック表の「変わった」。端末 `useStoreFeed.js`。仕様は `docs/sync-spec.md`「店に1本の常時接続」
  - 段2（2026-12-04 実装・User「進めよう」）: ルーム一覧は `rooms` の知らせ＋60秒の保険、在席は接続そのもの（DO が work_sessions を書く）。つながらないときは今までどおり
  - 段3（2026-12-04 実装・User「それでたのむ」）: 在庫の数（入出庫・棚卸の完了と訂正・過去の取込）・発注の記録・申し送り
  - 本番: Worker の反映（User・production-backend）で DO も作られる（D1 の migration は無し）。反映前のアプリは 404 を受けてつながない

## 検証
- SYNC-2 段3: worker vitest 875 passed ／ e2e `core/store-feed.spec.js` 5 passed ／ app vitest 2420 passed・build OK ／ E2E 全体 54 passed
- SYNC-2 段2: worker vitest 875 passed ／ app vitest 2420 passed（`useStoreFeed.test.js`・`usePresence.test.js`）・build OK ／ e2e `core/store-feed.spec.js` 4 passed・E2E 全体 53 passed
- SYNC-2 段1: worker vitest 873 passed（`StoreFeedDO.test.js`）／ app vitest 2418 passed（`useStoreFeed.test.js`）・build OK ／ e2e `core/store-feed.spec.js` 2 passed・E2E 全体 51 passed
- SYNC-1b: worker `npm test` 813 pass（`configPatch.test.js`）／ app `npm test` 2369 pass（`useStore.configPatch.test.js`）／ core `sync-merge.spec.js` 5 pass ／ E2E 全体 32 pass ／ build OK
- SYNC-1a: worker `npm test` 804 pass（`taskPatch.test.js`）／ app `npm test` 2364 pass ／ `e2e/tests/core/sync-merge.spec.js` 3 pass ／ build OK
