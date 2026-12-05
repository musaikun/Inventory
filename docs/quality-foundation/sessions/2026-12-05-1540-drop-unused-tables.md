# 2026-12-05 — 使っていない D1 table（handoffs・item_par_levels）を消す migration 0049

- version: 0.272.7 → **0.272.8**

User: 「handoffs と item_par_levels のテーブルも消して」。

- 対象: `handoffs`（申し送り・0032。機能は 2026-12-05 にやめた）、`item_par_levels`（適正在庫・0004。読み書きするコードが一度も無かった）。
  どちらも参照していたのはアカウント削除の DELETE だけ
- `worker/migrations/0049_drop_unused_tables.sql`: `DROP TABLE IF EXISTS` を2つ。索引 `idx_handoffs_created` と 0011 の trigger は table と一緒に消える
- `worker/src/accountDeletion.js`: 2つの DELETE を外した（テストの seed と期待からも外した）
- `scripts/migrate.sh`:
  - table を消す migration 用に `apply_if_present`（table が残っていれば当てる）を足し、0049 をそれで当てる
  - 0032 の印 `idx_handoffs_created` は 0049 で消えるので、0033 の印 `idx_tasks_note` で済みとみなすよう変えた（そのままだと実行のたびに 0032 で作り直して 0049 で消すことになる）
  - `worker/test/migrationScript.test.js` は両方の書き方を一覧として読む
- docs: `account-deletion-contract.md`（削除範囲）、`spec.md`（table 一覧）、`db-design-v2.md` 4.5b（構想として残し、消したことを書いた）、
  `d1-recovery-runbook.md`（0049 より前へ戻したときだけ残るので、あれば消す）、`tasks/RET-001.md`・`tasks/ITEM-001.md`（I-6 から外した）
- **本番の適用は User**（production-backend.yml。preflight → apply）。適用は migration → Worker deploy を続けて行うので、その短い間は旧 Worker の
  アカウント削除が「no such table」で失敗する（batch なので何も消えず、やり直せば通る）。旧 Worker へ戻すときは 0004 の item_par_levels と
  0032 の CREATE を先に当て直す（migration のコメントに書いた）。消えた行は Time Travel でしか戻らない
- 検証:
  - `cd worker && npx vitest run --maxWorkers=4` 74 files / 867 passed
  - 全 migration を名前順に空の SQLite へ当てると、2つの table・索引・trigger が残らない
  - `cd e2e && npm run test:core` は Windows では起動の script を cmd が読めず、`bash` で起こしても 49 本の migration を wrangler で当てるのが 180 秒に収まらず未実行。develop push の CI（E2E）で確かめる
- 残件: 本番 D1 への 0049 の適用（User）。前回洗い出したものはこれで全部片付いた
