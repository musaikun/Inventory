// 画面の最小確認（D-069）。本番へ出す関門に残す、画面を通る E2E はこのファイルだけ。
// 芯のテスト（tests/core）は画面を通さないので、「画面が真っ白で起動しない」「ログインできない」
// 「棚卸を締められない」を見逃す。ここが壊れると全員が使えなくなるため、最後の安全網として残す。
// 画面の細部（文言・並び・動き）は確かめない。それは変わり続けるので、関門の外の画面 E2E で見る。
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, login, startFirstStocktake, addItemWithQty, completeStocktake } from './helpers.js'

test('起動する: 画面が出て、読み込み中の例外が無い', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(page.getByText('ログイン・店舗の登録')).toBeVisible()
  expect(errors).toEqual([])
})

test('登録 → 棚卸を数えて完了 → 別の端末でログインできる', async ({ browser }) => {
  const deviceA = await browser.newContext()
  const a = await deviceA.newPage()
  acceptDialogs(a)
  const code = await registerStore(a, 'スモーク店')
  await startFirstStocktake(a)
  await addItemWithQty(a, 'トマト', 3)
  await completeStocktake(a)

  const deviceB = await browser.newContext()
  const b = await deviceB.newPage()
  acceptDialogs(b)
  await login(b, code)
  await expect(b.getByText('スモーク店')).toBeVisible()

  await deviceA.close()
  await deviceB.close()
})
