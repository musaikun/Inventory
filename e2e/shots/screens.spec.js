// 主要な画面を順に開いて撮る（HARN-001 の C）。画面の細部は確かめない。確かめるのは次の2つだけ:
//   - 撮れた画像（AI は Read で、人はファイルで見る）
//   - 画面を開いたときのブラウザの例外・console.error（summary.md に出し、例外があれば落とす）
// 画面は nav.js の「層の名前」で開き直す（再読み込みで開いていた画面に戻る仕組み → D-068）。
// 画面を足したら下の SCREENS に1行足す。
import { test, expect } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, completeStocktake } from '../tests/helpers.js'

const OUT = join(process.cwd(), '.shots')   // npm run shots は e2e/ で回る

// [ファイル名, 層の名前の並び（空 = ホーム）, 開いた後に押すもの]
const SCREENS = [
  ['01-home-today', [], async (p) => p.locator('.ht-modes').getByRole('tab', { name: '本日の状況' }).click()],
  ['02-home-menu', [], async (p) => p.locator('.ht-modes').getByRole('tab', { name: 'メニュー' }).click()],
  ['03-items-stock', ['sub:sessions']],
  ['04-item-detail', ['sub:sessions', 'item:トマト']],
  ['05-calendar', ['sub:calendar']],
  ['06-staff', ['staff']],
  ['07-report', ['report']],
  ['08-settings', ['settings']],
  ['09-history', ['history:']],
  ['10-hidden-items', ['hidden']],
]

test('主要な画面を撮る', async ({ page }) => {
  test.setTimeout(180_000)
  mkdirSync(OUT, { recursive: true })
  const only = (process.env.SHOTS || '').split(',').map((s) => s.trim()).filter(Boolean)
  const errors = []
  let at = 'login'
  page.on('pageerror', (e) => errors.push({ at, kind: '例外', text: e.message }))
  page.on('console', (m) => { if (m.type() === 'error') errors.push({ at, kind: 'console.error', text: m.text() }) })
  acceptDialogs(page)

  // 見本の店: 品目1つで棚卸を1回締めた店（ホーム・品目・履歴に中身が出る）
  await page.goto('/')
  await expect(page.getByText('ログイン・店舗の登録')).toBeVisible()
  await page.waitForTimeout(3000)   // 起動の演出が消えるのを待つ
  await page.screenshot({ path: join(OUT, '00-login.png') })
  await registerStore(page, '撮影の店')
  await startFirstStocktake(page)
  await addItemWithQty(page, 'トマト', 3)
  await completeStocktake(page)

  const shot = []
  for (const [name, keys, after] of SCREENS) {
    if (only.length && !only.some((o) => name.includes(o))) continue
    at = name
    await page.evaluate((k) => history.replaceState({ pt: 2, keys: k }, ''), keys)
    await page.reload()
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(800)
    if (after) { await after(page); await page.waitForTimeout(600) }
    await page.screenshot({ path: join(OUT, `${name}.png`) })
    shot.push(name)
  }

  const lines = [
    `# 画面の撮影（${new Date().toISOString()}）`, '',
    `撮った画面 ${shot.length + 1}枚: 00-login, ${shot.join(', ')}（e2e/.shots/*.png）`, '',
    errors.length ? `## ブラウザのエラー ${errors.length}件` : '## ブラウザのエラー 0件',
    ...errors.map((e) => `- [${e.at}] ${e.kind}: ${e.text.slice(0, 300)}`),
  ]
  writeFileSync(join(OUT, 'summary.md'), lines.join('\n') + '\n')
  console.log(lines.join('\n'))
  expect(errors.filter((e) => e.kind === '例外'), '画面を開いたときに例外が出た（summary.md）').toEqual([])
})
