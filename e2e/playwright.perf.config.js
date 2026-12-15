// 性能の計測（PERF-02 Lighthouse・PERF-03 同期の往復時間。週1・関門ではない）。ローカルの Worker とアプリに当てる
import base from './playwright.config.js'
import { defineConfig } from '@playwright/test'

export default defineConfig({
  ...base,
  testDir: './perf',
  testIgnore: [],
  retries: 0,
  reporter: 'list',
  outputDir: './.weekly/perf-results',
  use: { ...base.use, trace: 'off', screenshot: 'off' },
})
