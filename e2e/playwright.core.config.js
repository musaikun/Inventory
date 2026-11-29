// 根幹のE2E（tests/core）だけを、ブラウザも画面のビルドも無しで回す設定。
// `npm run test:core`。ローカル Worker（Miniflare）だけを起動する。全体の `npx playwright test` にも含まれる。
import { defineConfig } from '@playwright/test'

const WORKER_PORT = Number(process.env.E2E_WORKER_PORT || 8787)

export default defineConfig({
  testDir: './tests/core',
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: 'list',
  webServer: [
    {
      command: './scripts/start-worker.sh',
      url: `http://127.0.0.1:${WORKER_PORT}/health`,
      timeout: 180_000,
      reuseExistingServer: false,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
})
