// ホームを指で操作する: 欄の開閉は再読み込みのあとも同じ・下の2つは同じ大きさ・日付のカレンダーを下へ払っても再読み込みに渡さない（UX-001）
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore } from './helpers.js'

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

test('欄の開閉・下の2つのボタン・日付のカレンダー', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page, '指の店')
  await page.evaluate(() => history.replaceState({ pt: 2, keys: [] }, ''))
  await page.reload()
  await page.locator('.ht-modes').getByRole('tab', { name: 'ホーム', exact: true }).tap()
  await expect(page.locator('.ht-fab.add')).toBeInViewport()

  const boxes = await page.locator('.ht-fabs > button').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return `${r.width}x${r.height} ${getComputedStyle(e).borderRadius}` }))
  expect(boxes).toHaveLength(2)
  expect(new Set(boxes).size, boxes.join(' / ')).toBe(1)

  const cdp = await page.context().newCDPSession(page)
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  const mid = async l => { const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
  const drag = async ([x, y], [x2, y2]) => {
    await touch('touchStart', x, y)
    for (let i = 1; i <= 6; i++) await touch('touchMove', x + (x2 - x) * i / 6, y + (y2 - y) * i / 6)
    await touch('touchEnd')
  }

  // 日付のカレンダー: 下へ払うと前の月へ。ブラウザの動き（引っ張って再読み込み）には渡さない
  await page.getByRole('button', { name: '業務を追加', exact: true }).tap()
  await page.getByRole('button', { name: 'タスク', exact: true }).tap()
  await page.locator('.quick [data-row=day]').tap()
  const month = page.locator('.registration-month h2 b')
  const before = await month.textContent()
  await page.waitForTimeout(400)
  await page.evaluate(() => { window.__left = 0; addEventListener('touchmove', e => { if (!e.defaultPrevented) window.__left++ }) })
  const [x, y] = await mid(page.locator('.registration-month .jm-grid'))
  await drag([x, y - 80], [x, y + 120])
  await expect(month).not.toHaveText(before)
  expect(await page.evaluate(() => window.__left)).toBe(0)
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY)).toBe('none')
})

test('業務を長押しするとメニューが出る。指を離しても閉じず、明日にして元に戻せる', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page, '長押しの店')
  await page.evaluate(() => history.replaceState({ pt: 2, keys: [] }, ''))
  await page.reload()
  await page.locator('.ht-modes').getByRole('tab', { name: 'ホーム', exact: true }).tap()
  await page.getByRole('button', { name: '業務を追加', exact: true }).tap()
  await page.getByRole('button', { name: 'タスク', exact: true }).tap()
  await page.getByLabel('業務名').fill('ビールの発注')
  await page.getByRole('button', { name: '登録', exact: true }).tap()
  const row = page.locator('.ht-card', { hasText: 'ビールの発注' })
  await expect(row).toBeVisible()
  const b = await row.boundingBox(), at = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
  const menu = page.getByRole('dialog', { name: 'ビールの発注の操作' })
  await expect(menu).toBeVisible()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await menu.getByRole('button', { name: '明日にする' }).tap()
  await expect(menu).toHaveCount(0)
  await expect(page.locator('.ht-box.td')).not.toContainText('ビールの発注')
  await page.getByRole('button', { name: '元に戻す' }).tap()
  await expect(page.locator('.ht-box.td')).toContainText('ビールの発注')

  // 欄は押すと閉じ、再読み込みのあとも閉じたまま。見出しと件数は残る
  const td = page.locator('.ht-box.td')
  await td.locator('summary').first().tap()
  await expect(row).toBeHidden()
  await page.reload()
  await expect(td.locator('summary').first()).toContainText('0 / 1 完了')
  await expect(row).toBeHidden()
  await td.locator('summary').first().tap()
  await expect(row).toBeVisible()
})
