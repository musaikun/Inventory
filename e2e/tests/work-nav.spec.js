// 業務まわりの行き来（UX-01・05）。カレンダーは月でも日でもボタンの位置が同じ。よく使う所まで3回までで着く
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore } from './helpers.js'

test.use({ viewport: { width: 360, height: 640 } })

test('カレンダーは月でも日でもボタンが動かず、完了履歴と日の登録まで3回で着く', async ({ page }) => {
  acceptDialogs(page)
  await page.goto('/')
  await registerStore(page, '行き来の店')
  let taps = 0
  const tap = async (loc, opt) => { taps++; await loc.tap(opt) }

  await tap(page.getByRole('button', { name: 'カレンダーを開く' }))
  const jp = page.locator('.jp')
  const places = () => jp.evaluate(el => [...el.querySelectorAll('.wd button')].map(b => { const r = b.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join() }))
  await expect(jp.locator('.jm')).toBeVisible()
  await expect.poll(async () => Number((await places())[0]?.split(',')[0]), { message: '横から滑り込み終わる' }).toBe(12)
  const at = await places()
  expect(at.length).toBeGreaterThanOrEqual(8)
  await tap(jp.locator('.jm-c.today'), { position: { x: 20, y: 12 } })
  await expect(jp.locator('.dt')).toBeVisible()
  await expect.poll(places, { message: '日を開いても同じ場所' }).toEqual(at)
  await tap(jp.locator('.wd-g [data-k=task]'))
  await expect(page.locator('.wf h2').first()).toHaveText('タスクを追加')
  expect(taps, 'カレンダーの日に登録').toBe(3)
  await page.locator('.wf').getByRole('button', { name: 'キャンセル', exact: true }).tap()
  await jp.getByRole('button', { name: '戻る' }).tap()
  await expect(jp.locator('.jm')).toBeVisible()
  await expect.poll(places, { message: '月に戻っても同じ場所' }).toEqual(at)
  await jp.getByRole('button', { name: '戻る' }).tap()

  taps = 0
  await tap(page.getByRole('button', { name: '業務管理を開く' }))
  await tap(page.locator('.wp').getByRole('button', { name: '完了履歴' }))
  await expect(page.locator('.wp h2').first()).toHaveText('完了履歴')
  await tap(page.locator('.wp [data-k=table]'))
  await expect(page.locator('.wp [data-k=table]')).toHaveAttribute('aria-pressed', 'true')
  expect(taps, '繰り返しの実施の履歴').toBe(3)
})
