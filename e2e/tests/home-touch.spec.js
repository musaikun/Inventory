// ホームを指で操作する: 下の帯（なぞる・送ると縮む・上へ引く・戻る）・日付のカレンダーを下へ払っても再読み込みに渡さない（UX-001）
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore } from './helpers.js'
import { api } from './core/client.js'

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

test('日付のカレンダー', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page, '指の店')
  await page.evaluate(() => history.replaceState({ pt: 2, keys: [] }, ''))
  await page.reload()
  await page.locator('.ht-modes').getByRole('tab', { name: 'ホーム', exact: true }).tap()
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
})

test('下の帯: 送ると縮み、なぞると種類が替わり、上へ引くと開き、戻るで閉じる。ホームとメニューは切り替わらない', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page, '帯の店')
  await page.locator('.ht-modes').getByRole('tab', { name: 'ホーム', exact: true }).tap()
  const grip = page.locator('.dk-grip'), size = v => expect(grip).toHaveAttribute('aria-expanded', v)
  await expect(page.locator('.dk-big [data-k=someday]')).toBeInViewport({ ratio: 1 })   // 登録した直後も下にはみ出さない
  const [code, token] = await page.evaluate(() => [localStorage.getItem('_shop_code'), localStorage.getItem('_auth_token')])
  const day = n => new Date(Date.now() + 9 * 3600_000 + n * 86400_000).toISOString().slice(0, 10)
  let n = 0
  const stamp = Date.now().toString(36)   // 業務の ID は店をまたいで重ねられない（やり直したときに 404 になる）
  const add = async (text, x) => expect((await api('POST', `/store/${code}/tasks`, { token, body: { id: `t${stamp}${n++}`, text, date: day(0), assign: 'all', updatedAt: new Date().toISOString(), ...x } })).status).toBeLessThan(300)
  for (let i = 0; i < 14; i++) await add(`今日の仕事${i}`)
  await add('遅れた仕事', { date: day(-2) }); await add('明日の仕事', { date: day(1) })
  await page.reload()
  await expect(page.locator('.dk-big [data-k=today] b')).toHaveText('14')
  await size('true')

  const cdp = await page.context().newCDPSession(page)
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  const drag = async ([x, y], [x2, y2], n = 10) => {
    await touch('touchStart', x, y)
    for (let i = 1; i <= n; i++) await touch('touchMove', x + (x2 - x) * i / n, y + (y2 - y) * i / n)
  }
  const mid = async l => { const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
  const bar = k => page.locator(`.dk-bar [data-k=${k}]`), shown = page.locator('.ht-list [data-kind]:visible')
  // 帯の動きが終わるのを待つ（位置を測る前）。描き直される前に測ると、前の位置が返る
  const still = () => page.evaluate(async () => {
    const frame = () => new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f)))
    await frame()
    await Promise.allSettled(document.querySelector('.dk').getAnimations().map(a => a.finished))
    await frame()
  })

  await drag([195, 560], [195, 400]); await touch('touchEnd')
  await size('false')
  await expect(bar('today')).toBeInViewport({ ratio: 1 })

  // 今日 → これから までなぞる。間の、中身の無い種類（ルーティン・進行中）は飛ばす
  await drag(await mid(bar('today')), await mid(bar('future')))
  await touch('touchEnd')
  await expect(shown).toHaveAttribute('data-kind', 'future')
  expect(await page.evaluate(() => document.querySelector('.ht-body').scrollLeft)).toBe(0)

  const [x, y] = await mid(bar('past'))
  await drag([x, y], [x, y - 90]); await touch('touchEnd')
  await size('true')
  await expect(shown).toHaveAttribute('data-kind', 'future')
  // 種類を選んでも閉じない。下へ引くと閉じる
  await page.locator('.dk-big [data-k=today]').tap()
  await expect(shown).toHaveAttribute('data-kind', 'today')
  await size('true')
  const g = await mid(grip)
  await drag(g, [g[0], g[1] + 70]); await touch('touchEnd')
  await size('false')
  // ボタンの外を押しても閉じる。行を押したときは詳細も開き、戻るとホーム（閉じたまま）
  await grip.tap()
  await size('true')
  await page.locator('.ht-hd').tap()
  await size('false')
  await grip.tap()
  await size('true')
  await page.locator('.ht-list .ht-card:visible').first().tap({ position: { x: 60, y: 20 } })
  const detail = page.getByRole('dialog', { name: /^タスク：/ })
  await expect(detail).toBeVisible()
  await page.goBack()
  await expect(detail).toBeHidden()
  await size('false')
  await grip.tap()
  await size('true')
  await page.goBack()
  await size('false')
  // 押した指が上下に少しずれても、1回で効く
  await still()
  const past = await mid(bar('past'))
  expect(await page.evaluate(() => document.querySelector('.ht-page.p1').scrollTop), '入れ物が動いて帯が浮かない').toBe(0)
  await drag(past, [past[0] + 1, past[1] + 9], 2); await touch('touchEnd')
  await expect(shown).toContainText('遅れた仕事')
  // 1件だけで一覧が動かないときも、外を上下にスライドすると閉じる。左右では閉じない
  for (const to of [500, 300]) {
    await grip.tap()
    await size('true')
    await still()
    await drag([195, 400], [215, 402], 4); await touch('touchEnd')
    await size('true')
    await drag([195, 400], [195, to], 4); await touch('touchEnd')
    await size('false')
    await still()
  }

  // 一覧をはじいて、まだ流れているうちに押しても、1回で効く（ブラウザはこの1回に click を出さない）
  const today = await mid(bar('today'))
  await touch('touchStart', ...today); await touch('touchEnd')
  await expect(shown).toHaveAttribute('data-kind', 'today')
  // 開いたまま一覧を上へ流すと閉じる
  await page.evaluate(() => { const l = document.querySelector('.ht-list'); l.scrollTop = l.scrollHeight })
  await grip.tap()
  await size('true')
  await drag([195, 200], [195, 420], 5); await touch('touchEnd')
  await size('false')
  await still()
  await page.evaluate(() => { document.querySelector('.ht-list').scrollTop = 0 })
  await drag([195, 560], [195, 290], 5); await touch('touchEnd')
  await touch('touchStart', ...past); await touch('touchEnd')
  await expect(shown).toHaveAttribute('data-kind', 'past')
})
