import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, openRoom, joinAsGuest, qtyCell, overwriteQty } from './helpers.js'

// 招待の鍵を端末に残していなかったので、再読み込みで「招待リンクは無効です」と出て外れていた（SYNC-006・2026-12-31）
test('ゲストが再読み込みしても、同じルームへ戻って数え続けられる', async ({ browser }) => {
  const ctx = await browser.newContext()
  const host = await ctx.newPage(); acceptDialogs(host)
  await registerStore(host)
  await startFirstStocktake(host)
  await addItemWithQty(host, 'トマト', 7)
  const { page: guest } = await joinAsGuest(browser, await openRoom(host), '鈴木')
  await expect(qtyCell(guest, 'トマト')).toHaveText(/^\s*7\b/)

  for (const qty of [8, 9]) {
    await guest.reload()
    await expect(qtyCell(guest, 'トマト')).toBeVisible()
    await expect(guest.getByText('招待リンクは無効です')).toHaveCount(0)
    await overwriteQty(guest, 'トマト', qty)
    await expect(qtyCell(host, 'トマト')).toHaveText(new RegExp(`^\\s*${qty}\\b`))
  }
})
