// ホームを指で操作する: 下の帯（なぞる・送ると縮む・上へ引く・戻る）・日付のカレンダーを下へ払っても再読み込みに渡さない（UX-001）
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, showHomePage } from './helpers.js'
import { api } from './core/client.js'

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

test('日付のカレンダー', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page, '指の店')
  await page.evaluate(() => history.replaceState({ pt: 2, keys: [] }, ''))
  await page.reload()
  await showHomePage(page, 'ホーム')
  await expect(page.locator('.ht-fab.add')).toBeInViewport()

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
  await page.locator('.wk-g [data-k=task]').tap()
  await page.locator('.wf [data-day-open]').tap()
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
  await showHomePage(page, 'ホーム')
  await page.getByRole('button', { name: '業務を追加', exact: true }).tap()
  await page.locator('.wk-g [data-k=task]').tap()
  await page.locator('.wf .wf-t').fill('ビールの発注')
  await page.getByRole('button', { name: '登録', exact: true }).tap()
  const row = page.locator('.ht-card', { hasText: 'ビールの発注' })
  await expect(row).toBeVisible()
  const b = await row.boundingBox(), at = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
  const menu = page.getByRole('dialog', { name: 'ビールの発注の操作' })
  await expect(menu).toBeVisible()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await menu.getByRole('button', { name: '明日', exact: true }).tap()
  await expect(menu).toHaveCount(0)
  await expect(page.locator('.ht-box.td')).not.toContainText('ビールの発注')
  await page.getByRole('button', { name: '元に戻す' }).tap()
  await expect(page.locator('.ht-box.td')).toContainText('ビールの発注')
})

// 下の帯（HomeDock）。今日14件・期限超過1件・これから1件の店で始める
async function openDock(page) {
  acceptDialogs(page)
  await registerStore(page, '帯の店')
  await showHomePage(page, 'ホーム')
  await expect(page.locator('.dk-bar [data-k=someday]')).toBeInViewport({ ratio: 1 })   // 登録した直後も下にはみ出さない
  const [code, token] = await page.evaluate(() => [localStorage.getItem('_shop_code'), localStorage.getItem('_auth_token')])
  const day = n => new Date(Date.now() + 9 * 3600_000 + n * 86400_000).toISOString().slice(0, 10)
  let n = 0
  const stamp = Date.now().toString(36)   // 業務の ID は店をまたいで重ねられない（やり直したときに 404 になる）
  const add = async (text, x) => expect((await api('POST', `/store/${code}/tasks`, { token, body: { id: `t${stamp}${n++}`, text, date: day(0), assign: 'all', updatedAt: new Date().toISOString(), ...x } })).status).toBeLessThan(300)
  for (let i = 0; i < 14; i++) await add(`今日の仕事${i}`)
  await add('遅れた仕事', { date: day(-2) }); await add('明日の仕事', { date: day(1) })
  await page.reload()
  await expect(page.locator('.dk-bar [data-k=today] b')).toHaveText('14')

  const cdp = await page.context().newCDPSession(page)
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  /** 押す（1点）か、なぞる（2点） */
  const swipe = async ([x, y], [x2, y2] = [x, y], n = 6) => {
    await touch('touchStart', x, y)
    if (x !== x2 || y !== y2) for (let i = 1; i <= n; i++) await touch('touchMove', x + (x2 - x) * i / n, y + (y2 - y) * i / n)
    await touch('touchEnd')
  }
  const mid = async l => {
    const b = await l.boundingBox()
    return [b.x + b.width / 2, b.y + b.height / 2]
  }
  return { swipe, mid, bar: k => page.locator(`.dk-bar [data-k=${k}]`), kind: k => expect(page.locator('.ht-list [data-kind]:visible')).toHaveAttribute('data-kind', k) }
}

test('下の帯で種類を替える: なぞる・押す。指がずれても、一覧が流れていても1回で効く', async ({ page }) => {
  const { swipe, mid, bar, kind } = await openDock(page)
  const past = await mid(bar('past')), today = await mid(bar('today')), future = await mid(bar('future'))
  // 間の、中身の無い種類（繰り返し・進行中）は飛ばす。ホームとメニューは切り替わらない
  await swipe(today, future); await kind('future')
  expect(await page.evaluate(() => document.querySelector('.ht-body').scrollLeft)).toBe(0)
  await swipe(past, [past[0] + 1, past[1] + 9]); await kind('past')
  await swipe(today); await kind('today')
  await page.evaluate(() => { document.querySelector('.ht-list').scrollTop = 0 })
  await swipe([195, 560], [195, 290], 5); await swipe(past)   // 流れている間は、ブラウザが click を出さない
  await kind('past')
})
