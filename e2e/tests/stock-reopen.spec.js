// 完了した棚卸を続きから再開する（User決定 2026-11-30・migration 0039）。
// 守るもの: 再開は同じ棚卸（同じ id）を進行中へ戻す＝ルームの招待リンクが変わらない。完了し直すと記録は1件のまま新しい数に置き換わる。
// 再開した記録はサーバーに残る（session_reopens）・一覧に回数が出る。
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, completeStocktake, overwriteQty, openRoom, apiGet, qtyCell } from './helpers.js'

test('完了した棚卸を続きから再開し、同じ招待リンクのまま数を直して完了し直せる', async ({ page }) => {
  acceptDialogs(page)
  const code = await registerStore(page)
  await startFirstStocktake(page)
  await addItemWithQty(page, 'トマト', 3)
  await completeStocktake(page)

  const first = await apiGet(page, `/store/${code}/sessions`)
  const sid = first.body.find((s) => s.type === 'stock').id

  // ホームの「カレンダー ›」→ 今日 → 棚卸の記録 → 詳細の「続きから再開」
  // ホームはメニューの面で開くことがある（前に見ていた面を覚える）。本日の状況の面へ戻してから
  const toToday = page.locator('.ht-peek.up')
  if (await toToday.isVisible().catch(() => false)) { await toToday.click(); await page.waitForTimeout(600) }
  await page.locator('.ht-bh-go').getByRole('button', { name: 'カレンダーを開く' }).click()
  await page.locator('.jm-c.today').click()
  await page.getByText('棚卸 完了 ・ 1品目').click()
  await expect(page.getByText('1/1品目入力済み')).toBeVisible()
  await page.getByRole('button', { name: /続きから再開/ }).click()
  await expect(page.getByText(/の棚卸を直します$/)).toBeVisible()
  await page.getByRole('button', { name: '再開する', exact: true }).click()

  // 棚卸画面: どの時点の数を入れるかの帯。数は完了したときのまま戻っている
  await expect(page.locator('.reopen-bar')).toContainText('時点の数を入れてください')
  await expect(qtyCell(page, 'トマト')).toHaveText(/^\s*3\b/)
  const mid = await apiGet(page, `/store/${code}/sessions`)
  expect(mid.body.find((s) => s.id === sid)).toMatchObject({ status: 'active', reopenCount: 1 })

  // ルームを作り直しても、招待リンクは同じ棚卸（s=同じ id）
  const link = await openRoom(page)
  expect(link).toContain(`s=${sid}`)

  await overwriteQty(page, 'トマト', 5)
  await completeStocktake(page)

  const done = await apiGet(page, `/store/${code}/sessions`)
  expect(done.body.find((s) => s.id === sid)).toMatchObject({ status: 'completed', reopenedAt: null, reopenCount: 1 })
  const hist = await apiGet(page, `/store/${code}/history`)
  const mine = hist.body.filter((s) => s.sessionId === sid)
  expect(mine).toHaveLength(1)
  expect(mine[0].items.find((it) => it.item === 'トマト').qty).toBe(5)
})
