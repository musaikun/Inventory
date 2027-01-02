// 業務まわりの行き来（UX-01・05）。カレンダーは月でも日でもボタンの位置が同じ。よく使う所まで3回までで着く
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore } from './helpers.js'

test.use({ viewport: { width: 360, height: 640 } })

test('カレンダーは月でも日でもボタンが動かず、完了済みと日の登録まで3回で着く', async ({ page }) => {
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
  await tap(page.locator('.wp').getByRole('button', { name: '完了済み' }))
  await expect(page.locator('.wp h2').first()).toHaveText('完了済み')
  await tap(page.locator('.wp [data-k=table]'))
  await expect(page.locator('.wp [data-k=table]')).toHaveAttribute('aria-pressed', 'true')
  expect(taps, '繰り返しの実施の履歴').toBe(3)
})

test('カレンダー: 遅い・取得できないときに「業務はありません」と言い切らない。見出しと帯は動かず、再読み込みで直る', async ({ page }) => {
  acceptDialogs(page)
  await page.goto('/')
  await registerStore(page, '電波の店')
  let mode = 'slow', free = () => {}
  const held = new Promise(r => { free = r })
  await page.route(/\/store\/[^/]+\/tasks(\?|$)/, async r => {
    if (r.request().method() !== 'GET') return r.continue()
    if (mode === 'down') return r.abort()
    if (mode === 'slow') await held
    return r.continue()
  })
  await page.getByRole('button', { name: 'カレンダーを開く' }).tap()
  const jp = page.locator('.jp'), dt = jp.locator('.dt'), miss = jp.getByRole('alert')
  const places = () => jp.evaluate(el => ['.wd', '.jm-hd h2'].map(s => Math.round(el.querySelector(s).getBoundingClientRect().y)).join())
  await expect.poll(async () => Math.round((await jp.locator('.wd').boundingBox()).x)).toBe(0)
  // 明日を開く（登録したばかりの店でも業務が無い日）
  await jp.locator('.jm-c.today').tap({ position: { x: 20, y: 12 } })
  await jp.getByRole('button', { name: '次の日' }).tap()
  await expect(dt).toHaveCount(1)
  await expect(dt).toContainText('読み込み中…')
  const at = await places()
  mode = 'down'; free()
  await jp.getByRole('button', { name: '戻る' }).tap()
  await expect(jp.locator('.jp-main')).toHaveClass(/cal/)
  await jp.getByRole('button', { name: '戻る' }).tap()
  await expect(jp).toHaveCount(0)
  await page.getByRole('button', { name: 'カレンダーを開く' }).tap()
  await expect(miss).toContainText('取得できませんでした')
  await expect.poll(places).toBe(at)
  await jp.locator('.jm-c.today').tap({ position: { x: 20, y: 12 } })
  await jp.getByRole('button', { name: '次の日' }).tap()
  await expect(dt).toHaveCount(1)
  await expect(dt).not.toContainText('ありません')
  mode = 'ok'
  await miss.getByRole('button', { name: '再読み込み' }).tap()
  await expect(miss).toHaveCount(0)
  await expect(dt).toContainText('この日の業務はまだありません')
})
