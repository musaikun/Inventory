// 同じブラウザの2つのタブで同じ棚卸を開く（同じ localStorage・同じ端末 ID）。
// 守るもの: 片方で入れた数が、もう片方の保存・切断・タブを閉じることで消えない。
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, qtyCell, overwriteQty, controllableRoomSocket, completeStocktake, apiGet } from './helpers.js'

test('2つのタブ: 切れている間に入れてすぐ閉じたタブの数が、残ったタブと再読み込みの後に残る', async ({ browser }) => {
  const ctx = await browser.newContext()
  const net = await controllableRoomSocket(ctx)
  const a = await ctx.newPage()
  acceptDialogs(a)
  await registerStore(a)
  await startFirstStocktake(a)
  await addItemWithQty(a, 'トマト', 7)
  await addItemWithQty(a, 'なす', 2)
  await a.waitForTimeout(4000)   // D1 へ送り終える

  const b = await ctx.newPage()
  acceptDialogs(b)
  await b.goto('/')
  await expect(qtyCell(b, 'なす')).toHaveText(/^\s*2\b/)

  // 両方のタブが切れる。店の API も届かない
  await net.cut()
  await ctx.route(/\/store\//, r => r.abort())
  await overwriteQty(a, 'なす', 4)
  await overwriteQty(b, 'トマト', 9)
  await a.close()

  await expect(qtyCell(b, 'なす')).toHaveText(/^\s*4\b/)
  await expect(qtyCell(b, 'トマト')).toHaveText(/^\s*9\b/)
  await ctx.unroute(/\/store\//)
  await net.restore()
  await b.reload()
  await expect(qtyCell(b, 'なす')).toHaveText(/^\s*4\b/)
  await expect(qtyCell(b, 'トマト')).toHaveText(/^\s*9\b/)
  await ctx.close()
})

test('2つのタブを並べて開く: 片方で入れた数がもう片方に出て、完了した棚卸に入る', async ({ browser }) => {
  const ctx = await browser.newContext()
  const a = await ctx.newPage()
  acceptDialogs(a)
  const code = await registerStore(a)
  await startFirstStocktake(a)
  await addItemWithQty(a, 'トマト', 7)
  await addItemWithQty(a, 'なす', 2)
  await a.waitForTimeout(4000)

  const b = await ctx.newPage()
  acceptDialogs(b)
  await b.goto('/')
  await expect(qtyCell(b, 'なす')).toHaveText(/^\s*2\b/)
  await overwriteQty(a, 'なす', 4)
  await expect(qtyCell(b, 'なす')).toHaveText(/^\s*4\b/, { timeout: 2000 })
  await overwriteQty(b, 'トマト', 9)
  await b.getByRole('button', { name: 'キャンセル', exact: true }).click()   // 確定すると次の品目へ進む
  await completeStocktake(b)

  const { body } = await apiGet(b, `/store/${code}/history`)
  const rows = Object.fromEntries((Array.isArray(body) ? body : body.history ?? body.snapshots)[0].items.map(i => [i.item, i.qty]))
  expect(rows).toMatchObject({ なす: 4, トマト: 9 })
  await ctx.close()
})
