# リマインドの経路を認可の台帳へ載せる

- version: 0.316.1
- task: UX-001

- 0.316.0 の CI が、`/store/:code/reminders` が `quality/authz-cases.json` に無いことで止まった（画面は未公開）。2行足した。基準は変えていない
- 手元の検査に `node --test scripts/health/*.test.mjs e2e/scripts/*.test.mjs` が抜けていた。経路を足したら push の前に回す
- `check-api-contract.mjs` は、経路を関数で組み立てる `useReminders.ts`（`useNotices.ts` も同じ）の呼び先を読めない。本番 Worker より先に画面が出ても、`reminders:true` を受け取るまでこの経路は呼ばない（`TaskRemind.test.js`）
