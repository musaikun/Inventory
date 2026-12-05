// 端末の戻るは、開いているものを1枚ずつ閉じて最後はホーム → 終了の確認（User報告 2026-12-05「一回分しか戻らない」）。
// 続けて戻る（間にタップなし）でも途中でアプリを離れない。Android の Chrome の読み飛ばしそのものは
// Playwright の戻るでは起きないので、ここでは「戻るの中で受け皿を積まずに済む（積んだ分を使う）」ことを見る
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, completeStocktake } from './helpers.js'
import { openStockTab, openItemSheet } from './stockHelpers.js'

const depth = page => page.evaluate(() => (history.state?.pwaLayer ? Number(history.state.d) || 1 : 0))
async function back(page) { await page.goBack(); await page.waitForTimeout(400) }

test('品目・在庫 → 品目 を開いて続けて戻る: 品目 → 品目・在庫 → ホーム → 終了の確認', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page)
  await startFirstStocktake(page)
  await addItemWithQty(page, 'トマト', 3)
  await completeStocktake(page)
  await openStockTab(page)
  await openItemSheet(page, 'トマト')
  expect(await depth(page)).toBeGreaterThan(3)   // タップ1回に1枚ずつ積んである

  await back(page)
  await expect(page.locator('.is-sheet')).toHaveCount(0)
  await expect(page.locator('section.sub[aria-label="品目・在庫"]')).toBeVisible()
  await back(page)
  await expect(page.locator('section.sub[aria-label="品目・在庫"]')).toBeHidden()
  await back(page)
  await expect(page.getByText('アプリを終了しますか？')).toBeVisible()
  expect(await depth(page)).toBeGreaterThan(0)   // まだ受け皿の上（離れていない）
  await back(page)                                // 確認が出ている間の戻る＝やめる
  await expect(page.getByText('アプリを終了しますか？')).toHaveCount(0)
})

test('業務を開いて戻るとホーム、続けて戻ると終了の確認', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page)
  await page.locator('.ht-modes').getByRole('tab', { name: '本日の状況' }).click(); await page.waitForTimeout(600)
  await page.locator('.ht-bh-go').getByRole('button', { name: 'カレンダーを開く' }).click()
  await expect(page.locator('section.sub[aria-label="業務"]')).toBeVisible()
  await back(page)
  await expect(page.locator('section.sub[aria-label="業務"]')).toHaveCount(0)
  await back(page)
  await expect(page.getByText('アプリを終了しますか？')).toBeVisible()
})

test('スタッフ → 人 を開いて続けて戻る: 人 → スタッフ一覧 → ホーム → 終了の確認', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page)
  await page.locator('.ht-modes').getByRole('tab', { name: 'メニュー' }).click(); await page.waitForTimeout(600)
  await page.locator('.ht-sc', { hasText: 'スタッフ' }).click()
  await page.locator('.sp2-p').first().click()
  await expect(page.locator('.sp2-back')).toHaveText('‹ スタッフ')
  await back(page)
  await expect(page.locator('.sp2-back')).toHaveText('‹ 戻る')
  await back(page)
  await expect(page.locator('.sp2')).toHaveCount(0)
  await back(page)
  await expect(page.getByText('アプリを終了しますか？')).toBeVisible()
})
