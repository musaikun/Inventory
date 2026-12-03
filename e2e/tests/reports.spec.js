// 帳票（メニューの「帳票」・User決定 2026-12-04）。月を選んで棚卸表・在庫受払表を見て、CSV で出せる
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, completeStocktake } from './helpers.js'

test('帳票: 今月の棚卸表と在庫受払表を見て、CSV は英字の見出しで出る', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page)
  await startFirstStocktake(page)
  await addItemWithQty(page, 'トマト', 3)
  await completeStocktake(page)
  const peek = page.getByRole('button', { name: 'メニューへ' })
  if (await peek.isVisible().catch(() => false)) { await peek.click(); await page.waitForTimeout(600) }
  await page.locator('.ht-sc', { hasText: '帳票' }).click()
  await page.locator('.rpp-m').selectOption({ index: 0 })   // 今月
  await expect(page.locator('.rpp-paper')).toContainText('棚卸表')
  await expect(page.locator('.rpp-paper tbody')).toContainText('トマト')
  await expect(page.locator('.rpp-close')).toContainText('期末棚卸高')
  await expect(page.locator('.rpp-close')).toContainText('単価が無い 1品目は入っていません')
  await page.locator('.rpp-k', { hasText: '在庫受払表' }).click()
  await expect(page.locator('.rpp-paper thead')).toContainText('期首')
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /CSV/ }).click()])
  const text = await (await dl.createReadStream()).toArray().then(b => Buffer.concat(b).toString('utf8'))
  expect(text.replace(/^﻿/, '').split(/\r?\n/)[0]).toBe('period_from,period_to,item_code,item,unit,opening_qty,in_qty,out_qty,book_qty,counted_qty,diff_qty,unit_price,closing_amount')
  expect(text).toContain('トマト')
})
