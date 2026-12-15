# 2026-12-06 — App と Worker の写しを shared/ の1か所へ

- version: 0.272.10 → **0.272.11**

User: 「掃除→共通化の順で」。この記録は共通化の分（掃除は `2026-12-06-0149-cleanup-leftovers.md`）。

- 新しい `shared/`（リポジトリ直下）。App と Worker が同じファイルを import する。写しをテストで突き合わせる仕組みはやめた
  - `permissions.js`・`taskRights.js`・`configPatch.js`・`ledgerHash.js`: 2つの写しを1つに。`permissions` の表示名は App の新しい方
    （`数える（招待から参加）`・`並べ方`。Worker は表示名を使っていない）、`normalizeGroups`（Worker だけにあった）も入れた
  - `itemId.js`: 決め方（`itemIdFor`・`isItemId`）だけを shared に。App の `services/itemId.js`（`ensureItemIds`・`renameItemId`）と
    Worker の `src/itemId.js`（`itemIdMapJson`・`itemIdFromMapSql`）はそれぞれの分だけ残し、決め方は shared から読んで出し直す
  - import: App は `../../../shared/…`（App.vue は `../../shared/…`）、Worker は `../../shared/…`
  - `app/vite.config.js` に `server.fs.allow: ['..']`（dev で `../shared/` を配るため。vitest は以前から同じ）
  - 「サーバーと同じ中身」のテスト2つ（`useLedgerCheck.test.js`・`taskRights.test.js`）を外した（同じファイルなので要らない）
- 文書: `AGENTS.md` の主要ファイルに `shared/`、`api-design.md`・`spec.md`（F-14）・`tasks/REC-001.md` のパス
- 検証:
  - `cd app && npm run build` OK
  - `cd worker && npx vitest run --maxWorkers=4` 74 files / 867 passed
  - `cd worker && npx wrangler deploy --dry-run` 束ねられる（`../shared/` を含む）
  - `cd app && npx vitest run --maxWorkers=4 --testTimeout=30000 --hookTimeout=60000` 266 files / 2345 passed（突き合わせ2件を外した分だけ減った）
  - `node scripts/check-docs-links.mjs`（Windows でパスと CRLF を直した写し）OK
  - E2E は未実行（Windows で起動できない）。develop push の CI で確かめる
- 残件:
  - **本番 D1 へ 0050 の適用（User）**（前の記録から）
  - `push_subscriptions.prefs_json` を消す migration は、v0.272.10 以降の Worker が本番に出てから
  - 次の候補: `storeHandler.js`（2556行）・`App.vue`（5074行）の分割、`GuestResultView`／`SessionDetailPage` などの画面の重複
