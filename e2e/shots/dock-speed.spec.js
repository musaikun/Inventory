// 帯の開閉の重さ（手で回す道具。落とさない。DOCK_SPEED=1 npm run shots -- dock-speed）: 1回の開閉で、並べ直し・スタイルの計算・スクリプトに何ms使うか。CPU は6倍遅くする
import { test } from '@playwright/test'
import { acceptDialogs, registerStore } from '../tests/helpers.js'
import { api } from '../tests/core/client.js'

test('帯の開閉の重さ', async ({ page }) => {
  test.skip(!process.env.DOCK_SPEED, 'ふだんの撮影では回さない')
  test.setTimeout(120_000)
  acceptDialogs(page)
  await page.goto('/')
  await registerStore(page, '速さの店')
  const [code, token] = await page.evaluate(() => [localStorage.getItem('_shop_code'), localStorage.getItem('_auth_token')])
  const date = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
  for (let i = 0; i < 40; i++) await api('POST', `/store/${code}/tasks`, { token, body: { id: `sp${i}`, text: `業務${i}`, date, assign: 'anyone', note: 'メモ', updatedAt: new Date().toISOString() } })
  await page.reload()
  const row = page.locator('.ht-nm', { hasText: '業務0' }).first()
  await row.waitFor()
  await page.waitForTimeout(1500)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  const read = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]))
  const run = async (name, sel) => {
    const a = await read()
    const frames = await page.evaluate(async sel => {
      const gaps = []
      for (let i = 0; i < 6; i++) {
        document.querySelector(sel).click()
        let last = performance.now(); const end = last + 400
        while (last < end) { const t = await new Promise(requestAnimationFrame); gaps.push(t - last); last = performance.now() }
      }
      return gaps
    }, sel)
    const b = await read(), d = k => ((b[k] - a[k]) * 1000 / 6).toFixed(0)
    console.log(name, `並べ直し ${d('LayoutDuration')}ms（${((b.LayoutCount - a.LayoutCount) / 6).toFixed(0)}回） スタイル ${d('RecalcStyleDuration')}ms スクリプト ${d('ScriptDuration')}ms 合計 ${d('TaskDuration')}ms 遅いコマ(>25ms) ${(frames.filter(x => x > 25).length / 6).toFixed(1)} 最長 ${Math.max(...frames).toFixed(0)}ms`)
  }
  await run('ホーム', '.dk-grip')
  await page.evaluate(() => document.querySelectorAll('.ht-nm')[0].click())
  await page.waitForTimeout(1500)
  await run('詳細', '.wp .wd-grip')
})
