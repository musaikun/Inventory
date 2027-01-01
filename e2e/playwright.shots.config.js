// 画面を撮って確かめる（HARN-001 の C）。関門ではない。AI と人が画面の変更を目で見るための道具。
//   cd e2e && npm run shots                  … 主要な画面を全部撮る → e2e/.shots/*.png と summary.md
//   SHOTS=settings,staff npm run shots       … 名前に含む画面だけ
// ローカル Worker（Miniflare）と、それ向けにビルドしたアプリを立ち上げる。本番には触れない。
import base from './playwright.config.js'
import { defineConfig } from '@playwright/test'

export default defineConfig({
  ...base,
  testDir: './shots',
  testIgnore: [],
  retries: 0,
  reporter: 'list',
  outputDir: './.shots/test-results',
  // 1つの操作が見つからないまま、全体の時間を使い切らない
  use: { ...base.use, actionTimeout: 10_000, trace: 'off', screenshot: 'off' },
})
