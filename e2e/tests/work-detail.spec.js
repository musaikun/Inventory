// 業務の詳細（全面・開いたままの帯・重なり → UX-07）。狭い画面（360px）で確かめる
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore } from './helpers.js'
import { api } from './core/client.js'

test.use({ viewport: { width: 360, height: 640 } })

test('詳細の帯: 外を触っても閉じない・引き上げ・書く間は隠れる・戻るは1枚ずつ', async ({ page }) => {
  acceptDialogs(page)
  await page.goto('/')
  await registerStore(page, '詳細の店')
  const [code, token] = await page.evaluate(() => [localStorage.getItem('_shop_code'), localStorage.getItem('_auth_token')])
  const date = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
  await api('POST', `/store/${code}/tasks`, { token, body: { id: 'wd1', text: '牛乳の発注', date, assign: 'anyone', note: '2箱', updatedAt: new Date().toISOString() } })
  await page.reload()
  await page.locator('.ht-nm', { hasText: '牛乳の発注' }).first().tap()
  const wp = page.locator('.wp').last(), grip = wp.locator('.wd-grip'), copy = wp.locator('[data-k=copy]')
  await expect(wp.locator('[data-k=edit]')).toBeInViewport({ ratio: 1 })
  await expect(copy).not.toBeInViewport()
  await grip.tap()
  await expect(copy).toBeInViewport({ ratio: 1 })
  expect(await wp.locator('.wp-body').evaluate(b => { b.scrollTop = b.scrollHeight; const f = b.querySelector('.task-files').getBoundingClientRect(); b.scrollTop = 0; return f.bottom }), '中身の終わりまで、帯の上に送れる').toBeLessThanOrEqual(await wp.locator('.wd').evaluate(d => d.getBoundingClientRect().top))
  await wp.locator('h2').tap()
  await expect(copy, '外を触っても開いたまま').toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.wp *')].every(e => { const r = e.getBoundingClientRect(); return !r.width || (r.left >= -1 && r.right <= innerWidth + 1) })), '横にはみ出さない').toBe(true)
  await grip.tap()
  await expect(copy).not.toBeInViewport()

  await wp.getByLabel('メモに追記').tap()
  await expect(wp.locator('[data-k=edit]'), '書いている間は帯を隠す').not.toBeInViewport()
  await page.evaluate(() => document.activeElement.blur())
  await expect(wp.locator('[data-k=edit]')).toBeInViewport({ ratio: 1 })

  // お気に入りに入れて、シートを閉じても詳細に残る。編集の上からの戻るは1枚ずつ
  await grip.tap()
  await wp.locator('[data-k=fav]').tap()
  await page.getByRole('button', { name: /お気に入りに入れる/ }).tap()
  await expect(wp.locator('[data-k=fav]')).toContainText('登録済み')
  await wp.locator('[data-k=edit]').tap()
  const form = page.getByRole('dialog', { name: 'タスク編集' })
  await expect(form).toBeVisible()
  await page.goBack(); await expect(form).toBeHidden(); await expect(wp).toBeVisible()
  await page.goBack(); await expect(page.locator('.wp')).toHaveCount(0)
})
