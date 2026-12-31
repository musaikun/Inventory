import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, openRoom, joinAsGuest, qtyCell, overwriteQty, controllableRoomSocket } from './helpers.js'

// つながっていない間に直して再読み込みすると、つながったときに古い数へ戻っていた（SYNC-006・2026-12-31）。
// ページそのものは読めないと再読み込みできないので、ルームへの接続だけを切ったまま再読み込みする
async function setup(browser, { hostNet = false, guestNet = false } = {}) {
  const ctx = await browser.newContext()
  let net = hostNet ? await controllableRoomSocket(ctx) : null
  const host = await ctx.newPage(); acceptDialogs(host)
  await registerStore(host)
  await startFirstStocktake(host)
  await addItemWithQty(host, 'トマト', 7)
  const { page: guest } = await joinAsGuest(browser, await openRoom(host), '鈴木', { setup: async (c) => { if (guestNet) net = await controllableRoomSocket(c) } })
  await expect(qtyCell(guest, 'トマト')).toHaveText(/^\s*7\b/)
  return { host, guest, net }
}
const has = (page, qty) => expect(qtyCell(page, 'トマト')).toHaveText(new RegExp(`^\\s*${qty}\\b`), { timeout: 40_000 })

test('オーナーが切れている間に直して再読み込みしても、つながったら直した数が全員に出る', async ({ browser }) => {
  const { host, guest, net } = await setup(browser, { hostNet: true })
  await net.cut()
  await overwriteQty(host, 'トマト', 9)
  await net.pageOnline()
  await host.reload()
  await has(host, 9)
  await net.restore()
  await has(guest, 9)
  await has(host, 9)
})

test('ゲストが切れている間に直して再読み込みしても外れず、つながったら直した数が全員に出る', async ({ browser }) => {
  const { host, guest, net } = await setup(browser, { guestNet: true })
  await net.cut()
  await overwriteQty(guest, 'トマト', 9)
  await net.pageOnline()
  await guest.reload()
  await has(guest, 9)
  await expect(guest.getByText('招待リンクは無効です')).toHaveCount(0)
  await net.restore()
  await has(host, 9)
  await has(guest, 9)
})
