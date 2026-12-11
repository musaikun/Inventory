// 品目の情報を直すと別の端末にも届き、名前を変えても在庫と記録がつながること。
// ITEM-001（品目を名前ではなく変わらない ID で結ぶ）の前後で守るもの。
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, login, startFirstStocktake, addItemWithQty, completeStocktake, startAnotherStocktakeToday } from './helpers.js'
import { openStockTab, openItemSheet, closeItemSheet, padMove, recordMoves, stockCell, stockRow } from './stockHelpers.js'

/** 品目シートで項目を押してその場で直す（「編集する」はやめた・User 2026-12-05） */
async function editItem(page, item, { name, unit, price }) {
  await openItemSheet(page, item)
  const put = async (label, v) => {
    await page.getByRole('button', { name: label }).click()
    await page.locator('.cf-input').fill(String(v))
    await page.locator('.cf-acts .cf-btn.pri').click()
    await expect(page.locator('.cf-input')).toHaveCount(0)
  }
  // 項目のボタンの名前は「見える項目名・今の値・を直す」（例: 単位個を直す）
  if (unit != null) await put(/^単位.*を直す$/, unit)
  if (price != null) await put(/^単価.*を直す$/, price)
  if (name != null) await put(`${item}の名前を直す`, name)
  await closeItemSheet(page)
}

async function storeWithCountedItem(browser, item, qty) {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  acceptDialogs(page)
  const code = await registerStore(page)
  await startFirstStocktake(page)
  await addItemWithQty(page, item, qty)
  await completeStocktake(page)
  await openStockTab(page)
  return { ctx, page, code }
}

test('品目の単位・単価を直すと、別の端末にも届く', async ({ browser }) => {
  const { ctx: ctxA, page: a, code } = await storeWithCountedItem(browser, 'トマト', 7)
  await editItem(a, 'トマト', { unit: '箱', price: 300 })
  await expect(stockCell(a, 'トマト')).toContainText('箱')

  const ctxB = await browser.newContext()
  const b = await ctxB.newPage()
  acceptDialogs(b)
  await login(b, code)
  await openStockTab(b)
  await expect(stockCell(b, 'トマト')).toContainText('7')
  await expect(stockCell(b, 'トマト')).toContainText('箱')
  await ctxA.close()
  await ctxB.close()
})

test('品目の名前を変えても、在庫の数（棚卸＋入出庫）がつながったまま。別の端末でも', async ({ browser }) => {
  // 記録は品目の変わらない ID で結ぶ（ITEM-001 I-4a）。以前は名前で結んでいたので、名前を変えると「棚卸なし」になった
  const { ctx, page: a, code } = await storeWithCountedItem(browser, 'トマト', 7)
  await openItemSheet(a, 'トマト')
  await padMove(a, 'in', 5)
  await recordMoves(a)
  await openItemSheet(a, 'トマト')
  await expect(a.locator('.is-val')).toHaveText(/^\s*12/)
  await closeItemSheet(a)

  // 名前を変えられるのは棚卸の中の「品目を編集」。数は入れずに名前だけ変えて、棚卸を止めてホームへ
  await a.locator('section.sub:visible .sub-back').click()   // 在庫からホームへ（下のタブはやめた）
  await startAnotherStocktakeToday(a)
  await a.getByRole('row', { name: /^トマト(\s|$)/ }).getByRole('button', { name: '編集' }).click()
  // 「編集」は登録内容の画面（品目の情報・ItemFormModal・D-070）
  await a.locator('#if-name').fill('ミニトマト')
  await a.locator('.if-sheet .if-btn.pri').click()
  await expect(a.getByRole('row', { name: /^ミニトマト(\s|$)/ })).toBeVisible()
  await a.locator('.home-btn').click()
  const pause = a.locator('.leave-btn').first()
  if (await pause.isVisible().catch(() => false)) await pause.click()

  await openStockTab(a)
  await expect(stockRow(a, 'ミニトマト')).toBeVisible()
  await expect(stockCell(a, 'ミニトマト')).toContainText('12', { timeout: 3000 })

  // 別の端末（localStorage 空）: 前の棚卸と入出庫はサーバーから届き、古い名前のまま。ID で新しい名前につながる
  const ctxB = await browser.newContext()
  const b = await ctxB.newPage()
  acceptDialogs(b)
  await login(b, code)
  await openStockTab(b)
  await expect(stockCell(b, 'ミニトマト')).toContainText('12')
  await ctxB.close()
  await ctx.close()
})
