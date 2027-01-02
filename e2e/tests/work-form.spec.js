// 業務の登録（全面のページ → UX-06）。何を選んでも、上の欄・下の6つ・キャンセル・登録の位置が動かないことを、狭い画面で測る
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore } from './helpers.js'

test.use({ viewport: { width: 360, height: 640 } })

test('登録のページ: 中身を替えても、種類を変えても、ボタンの位置は動かない', async ({ page }) => {
  acceptDialogs(page)
  await page.goto('/')
  await registerStore(page, '登録の店')
  const wf = page.locator('.wf'), tile = k => wf.locator(`.wd-g [data-k=${k}]`), press = name => wf.getByRole('button', { name, exact: true })
  /** 名前の欄・下の6つ・帯のボタンの位置と大きさ */
  const places = () => wf.evaluate(f => [f.querySelector('.wf-t'), ...f.querySelectorAll('.wd-g button, footer button')].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join() }))
  const open = async kind => { await page.getByRole('button', { name: '業務を追加', exact: true }).tap(); await page.locator(`.wk-g [data-k=${kind}]`).tap() }
  await open('task')
  const at = await places()
  expect(at).toHaveLength(9)
  const same = async why => expect(await places(), why).toEqual(at)
  const whole = async () => expect(await wf.evaluate(f => [...f.querySelectorAll('*')].every(e => { const r = e.getBoundingClientRect(); return !r.width || (r.left >= -1 && r.right <= innerWidth + 1) })), '横にはみ出さない').toBe(true)

  await wf.locator('.wf-t').fill('明日 15時に発注')
  await expect(wf.locator('.hints button').first()).toBeVisible()
  await same('名前から出る候補')
  await press('未定').tap(); await same('日付を未定に（時刻が使えなくなる）')
  await wf.getByRole('group', { name: '日付' }).getByRole('button', { name: '今日', exact: true }).tap()
  for (const k of ['time', 'list', 'memo', 'day']) { await tile(k).tap(); await same(k); await whole() }
  await tile('list').tap()
  for (let i = 0; i < 8; i++) { await wf.getByLabel('サブタスクを書く').fill(`項目${i}`); await press('追加').tap() }
  await same('サブタスクを8個足す')
  await expect(wf.getByLabel('サブタスク8', { exact: true })).toBeInViewport()

  // 種類を変えても同じ場所
  await press('種類を変える').tap()
  await page.locator('.wk-g [data-k=event]').tap()
  await same('予定に変える')
  await press('種類を変える').tap()
  await page.locator('.wk-g [data-k=task]').tap()
  await wf.locator('[data-slot=rule]').tap()
  await same('繰り返しを開く')
  for (const r of ['毎週', '毎月', '毎日']) { await press(r).tap(); await same(r); await whole() }
  await press('毎週').tap()
  await wf.locator('[aria-label=曜日] [aria-pressed=true]').tap()
  await expect(wf.locator('.wf-why')).toHaveText('曜日を選んでください')
  await same('登録できない理由が出る')
  await press('キャンセル').tap()
  await page.getByRole('button', { name: /捨てて閉じる/ }).tap()
  await expect(wf).toHaveCount(0)
  for (const k of ['task', 'event']) { await open(k); await same(k); await whole(); await press('キャンセル').tap() }
})

test('サブタスクのあるタスクも、メモと設定が使え、残りがあれば確かめてから済みにする', async ({ page }) => {
  acceptDialogs(page)
  await page.goto('/')
  await registerStore(page, 'サブタスクの店')
  const wf = page.locator('.wf'), tile = k => wf.locator(`.wd-g [data-k=${k}]`), use = k => page.locator(`.wp [data-k=${k}]`)
  await page.getByRole('button', { name: '業務を追加', exact: true }).tap()
  await page.locator('.wk-g [data-k=task]').tap()
  await wf.locator('.wf-t').fill('閉店作業')
  await tile('list').tap()
  for (const t of ['火の元', '施錠']) { await wf.getByLabel('サブタスクを書く').fill(t); await wf.getByRole('button', { name: '追加', exact: true }).tap() }
  await tile('memo').tap()
  await wf.locator('textarea').fill('鍵は棚の上\n手順 https://example.com/manual を見て。業者 03-1234-5678')
  await wf.getByRole('button', { name: '登録', exact: true }).tap()
  await expect(wf).toHaveCount(0)
  await page.getByRole('button', { name: /^閉店作業 サブタスク/ }).first().tap()
  await expect(page.getByText('鍵は棚の上')).toBeVisible()
  const web = page.getByRole('link', { name: 'https://example.com/manual', exact: true })
  await expect(web).toHaveAttribute('target', '_blank')
  await expect(web).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(page.getByRole('link', { name: '03-1234-5678' })).toHaveAttribute('href', 'tel:0312345678')
  await expect(use('memo')).toBeEnabled()
  await expect(use('set')).toBeEnabled()
  await page.getByRole('button', { name: '火の元', exact: true }).tap()
  await use('done').tap()
  await expect(page.getByText('サブタスクが 1件 残っています', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: '済みにする', exact: true }).last().tap()
  await expect(use('done')).toContainText('済みを戻す')
})
