// WebKit（iPhone の Safari と同じエンジン）でも画面の最小確認（smoke）が通るか（UX-06・週1・関門ではない）。
// Playwright の webkit を使う。ブラウザは quality-weekly.yml が入れる（手元では npx playwright install webkit）
import base from './playwright.config.js'
import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: ['smoke.spec.js'],
  retries: 0,
  reporter: [['list'], ['json', { outputFile: '.weekly/webkit.json' }]],
  outputDir: './.weekly/webkit-results',
  use: { ...base.use, ...devices['iPhone 13'], launchOptions: {}, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' },
})
