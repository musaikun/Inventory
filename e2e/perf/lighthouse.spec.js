// Lighthouse の性能（PERF-02・週1・関門ではない）。モバイル（Lighthouse の既定）で3回測り、中央値を .weekly/lighthouse.json へ。
// 対象はローカルで build した画面の入口（ログインの画面）。本番の速さではなく、回帰を見つけるための数
import { test, chromium } from '@playwright/test'
import lighthouse from 'lighthouse'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const OUT = join(process.cwd(), '.weekly')
const PORT = 9333

test('Lighthouse（モバイル・3回の中央値）', async ({ baseURL }) => {
  test.setTimeout(300_000)
  const browser = await chromium.launch({ args: [`--remote-debugging-port=${PORT}`], executablePath: process.env.PW_CHROMIUM_PATH || undefined })
  const runs = []
  try {
    for (let i = 0; i < 3; i++) {
      const r = await lighthouse(`${baseURL}/`, { port: PORT, output: 'json', onlyCategories: ['performance'], logLevel: 'error' })
      const a = r.lhr.audits
      runs.push({
        score: Math.round(r.lhr.categories.performance.score * 100),
        lcp_ms: Math.round(a['largest-contentful-paint'].numericValue),
        tbt_ms: Math.round(a['total-blocking-time'].numericValue),
        cls: Math.round(a['cumulative-layout-shift'].numericValue * 1000) / 1000,
      })
    }
  } finally { await browser.close() }
  const sorted = [...runs].sort((x, y) => x.score - y.score)
  const median = sorted[1]
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, 'lighthouse.json'), JSON.stringify({ at: new Date().toISOString(), lighthouse: '13.8.0', form: 'mobile', runs, median }, null, 2) + '\n')
  console.log(`Lighthouse の性能: 中央値 ${median.score}（${runs.map((r) => r.score).join('・')}）`)
})
