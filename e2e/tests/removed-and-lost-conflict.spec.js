// 見ていない間に未入力へ戻された品目と、まとめ役の再読み込みで消えた競合のカード（SYNC-006・2027-01-01）
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, openRoom, joinAsGuest, qtyCell, overwriteQty, controllableRoomSocket } from './helpers.js'

async function setup(browser) {
  const hostCtx = await browser.newContext()
  const host = await hostCtx.newPage(); acceptDialogs(host)
  await registerStore(host)
  await startFirstStocktake(host)
  await addItemWithQty(host, 'トマト', 7)
  await addItemWithQty(host, 'なす', 2)
  let net
  const g = await joinAsGuest(browser, await openRoom(host), '鈴木', { setup: async (c) => { net = await controllableRoomSocket(c) } })
  await expect(qtyCell(g.page, 'なす')).toHaveText(/^\s*2\b/)
  return { host, guest: g.page, net, close: async () => { await g.ctx.close(); await hostCtx.close() } }
}

test('切れている間にほかの人が未入力へ戻した品目は、つながると手元でも未入力になる', async ({ browser }) => {
  const { host, guest, net, close } = await setup(browser)
  await net.cut()
  await qtyCell(host, 'トマト').click()
  await host.getByRole('button', { name: '未入力に戻す' }).click()
  await expect(qtyCell(host, 'トマト')).not.toHaveText(/7/)
  await overwriteQty(guest, 'なす', 5)   // 自分が切れている間に入れた分は残る
  await expect(qtyCell(guest, 'トマト')).toHaveText(/^\s*7\b/)
  await net.restore()
  await expect(qtyCell(guest, 'トマト')).not.toHaveText(/7/, { timeout: 40_000 })
  await expect(qtyCell(host, 'なす')).toHaveText(/^\s*5\b/)
  await close()
})

test('まとめ役が再読み込みしても競合のカードが出直し、選んだ数に全員が揃う', async ({ browser }) => {
  const { host, guest, net, close } = await setup(browser)
  await net.cut()
  await overwriteQty(guest, 'なす', 4)
  await overwriteQty(host, 'なす', 6)
  await net.restore()
  const card = host.locator('.conflict-resolve-card').filter({ hasText: 'なす' })
  await expect(card).toBeVisible({ timeout: 40_000 })
  await host.reload()
  await expect(card).toBeVisible({ timeout: 40_000 })
  await expect(card).toContainText('鈴木: 4')
  await card.getByRole('button', { name: /合計/ }).click()
  for (const p of [host, guest]) await expect(qtyCell(p, 'なす')).toHaveText(/^\s*10\b/)
  await expect(guest.getByText('競合中 — まとめ役が解決中')).toHaveCount(0)
  await expect(card).toHaveCount(0)
  await close()
})
