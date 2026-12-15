# 2026-12-12 08:50 UTC — HEALTH-001 Phase 4 C: 認可の台帳（G-SEC-4）

- 依頼: User「つづけよう」（Phase 4 の C の続き）
- 変更:
  - `worker/test/authzSweep.sqlite.test.js`（新）: Worker の全65経路を1つずつ、トークン無し・別の店のトークンで叩き、401・403 で断る（DO・R2 に届かない）ことを見る。
    鍵を持たずに呼べる14経路は理由とその経路の鍵の検査。店の境界（写真・完了の結果を別の店の URL で読めない）
  - `worker/test/authzRevocation.sqlite.test.js`（新）: スタッフを止める・消す・権限を外すと、同じトークンの次の要求から断る
  - `RoomDO.joinAuth.test.js`: 未参加ソケットの一覧に `note`・`guests_closed` が抜けていたのを足した
  - `quality/authz-cases.json`（新・経路65・メッセージ24・店の境界51・取り消し6）。`ledgers.mjs` に照合先（Worker の経路・RoomDO の case・取り消しの種類）と SEC-04.run・SEC-16.run・SEC-04.ledger。
    2つの台帳のテストを1回の vitest で（約5秒）
  - `run.mjs` の `--out` が絶対パスをリポジトリの中に作っていた（`join`）。`resolve` に直し、Phase 2 の commit で誤って入った `tmp/…/h/`（手元の採点結果）を消した
  - 文書: security-review・feature-checklist（経路を足したら authzSweep と台帳に1行）・health-assessment §9・HEALTH-001
- 確かめたこと: `orders` を店の認証から外すと authzSweep の `GET /store/*/orders` だけが落ちる。手元の採点で G-DATA-2・G-SEC-4 とも pass
- 検証（Node 24）: worker 1035件・health 58件・app build・check-rubric・docs-links・status・structure・lint
- version: 0.285.8
- 残件: D（点の低下の通知・課題の追跡）。push 時に Dependabot が既定のブランチに5件（high 1）と出した。中身は未確認
