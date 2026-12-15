// ゲストの受付を止める（User決定 2026-12-08）。以前の「受付終了」はルームごと解散していた。
// 守るもの: 止めると入っているゲストは外れ、同じ招待リンクでも入れない。ルームは残り、まとめ役は数を入れ続けられる。
// 再開すると同じリンクで入れる。
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, openRoom, joinAsGuest, qtyCell, overwriteQty } from './helpers.js'

test('ゲストの受付を止めるとゲストは外れて入れず、再開すると同じリンクで入れる', async ({ browser }) => {
  const hostCtx = await browser.newContext()
  const host = await hostCtx.newPage()
  acceptDialogs(host)
  await registerStore(host)
  await startFirstStocktake(host)
  await addItemWithQty(host, 'トマト', 7)
  const invite = await openRoom(host)
  const { ctx: guestCtx, page: guest } = await joinAsGuest(browser, invite, '鈴木')
  await expect(qtyCell(guest, 'トマト')).toHaveText(/^\s*7\b/)

  // まとめ役: 招待の詳細 →「受付を止める」→ 確認
  await host.locator('.sync-banner').getByRole('button', { name: '詳細' }).click()
  await host.getByRole('button', { name: '受付を止める' }).click()
  await host.getByRole('button', { name: '受付を止める' }).last().click()
  await expect(host.getByText('ゲストの受付を止めています')).toBeVisible()
  await expect(guest.getByText('まとめ役がゲストの受付を止めたため、退室しました')).toBeVisible()

  // 同じリンクで入り直そうとしても入れない
  const late = await (await browser.newContext()).newPage()
  acceptDialogs(late)
  await late.goto(invite)
  await late.getByPlaceholder(/./).last().fill('佐藤')
  await late.getByRole('button', { name: '参加する' }).click()
  await expect(late.getByText(/受付を止めています/)).toBeVisible()

  // まとめ役は続けられる（ルームは残っている）
  await host.getByText('棚卸に戻る').click()
  await overwriteQty(host, 'トマト', 9)

  // 再開 → 同じリンクで入れて、数が揃う
  await host.locator('.app-header').getByTitle(/招待/).first().click()
  await host.getByRole('button', { name: '受付を再開' }).click()
  await expect(host.getByText('参加を受け付け中')).toBeVisible()
  const { ctx: g2Ctx, page: g2 } = await joinAsGuest(browser, invite, '田中')
  await expect(qtyCell(g2, 'トマト')).toHaveText(/^\s*9\b/)

  await g2Ctx.close()
  await guestCtx.close()
  await hostCtx.close()
})
