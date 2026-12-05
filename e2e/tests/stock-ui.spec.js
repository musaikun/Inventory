// 在庫タブの操作を棚卸・品目整理とそろえる（User 2026-12-02・モック https://claude.ai/artifact/BVynCT6tmqVzc3B5nyPdKG）
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, completeStocktake } from './helpers.js'
import { openStockTab, openItemSheet, stockRow, stockCell, swipe } from './stockHelpers.js'

async function storeWith(page, items) {
  acceptDialogs(page)
  await registerStore(page)
  await startFirstStocktake(page)
  for (const [n, q] of items) await addItemWithQty(page, n, q)
  await completeStocktake(page)
  await openStockTab(page)
}

test('在庫の行は払っても隠れない。品目の情報シートに「編集する」「非表示」は無い（D-067・2026-12-05）', async ({ page }) => {
  await storeWith(page, [['トマト', 3], ['玉ねぎ', 5]])
  await swipe(stockRow(page, '玉ねぎ'), -260)
  await expect(stockCell(page, '玉ねぎ')).toContainText('5')
  await openItemSheet(page, '玉ねぎ')
  await expect(page.locator('.is-sheet').getByRole('button', { name: /編集する|非表示/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '単位を直す' })).toBeVisible()
})

test('品目の詳細で前後の品目へ（ボタンと左右スワイプ）', async ({ page }) => {
  await storeWith(page, [['トマト', 3], ['玉ねぎ', 5], ['牛乳', 2]])
  await openItemSheet(page, 'トマト')
  const name = page.locator('.is-sheet .is-name')
  const first = await name.innerText()
  await page.locator('.is-pager').getByRole('button', { name: '次の品目' }).click()
  const second = await name.innerText()
  expect(second).not.toBe(first)
  await expect(page.locator('.is-pager')).toContainText('2 / 3')
  await swipe(page.locator('.is-sheet'), 220)   // 右へ → 前の品目
  await expect(name).toHaveText(first)
  await swipe(page.locator('.is-sheet'), -220)  // 左へ → 次の品目
  await expect(name).toHaveText(second)
})

test('業務の「まだ入庫していない発注」から、品目・在庫の入出庫にその発注が入る', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page)
  await startFirstStocktake(page)
  await addItemWithQty(page, 'トマト', 3)
  await completeStocktake(page)
  const d = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
  await page.evaluate((date) => localStorage.setItem('inventory_orders_v1', JSON.stringify([{ id: 'o1', date, supplier: '青果店', lines: [{ item: 'トマト', qty: 2 }] }])), d)
  await page.reload()
  const toToday = page.locator('.ht-peek.up')
  if (await toToday.isVisible().catch(() => false)) { await toToday.click(); await page.waitForTimeout(600) }
  await page.locator('.ht-bh-go').getByRole('button', { name: 'カレンダーを開く' }).click()
  await expect(page.locator('.jp-ord').first()).toContainText('まだ入庫していない発注 1件')
  await page.locator('.jp-ord').first().click()
  await expect(page.locator('.sp-ordon')).toContainText('青果店 の発注から入れています')
  await expect(stockCell(page, 'トマト')).toContainText('5')
})
