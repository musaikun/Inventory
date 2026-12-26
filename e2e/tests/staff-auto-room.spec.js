// ルームを作らずに始めた棚卸にスタッフが入っても、ルームと同じに動く（User決定 2026-12-08）。
// 守るもの: 店のセッションは始めた時点でルームに載る＝あとから入ったスタッフの端末に数が届き、
// 片方が完了するともう片方も閉じてホームへ戻る（完了後に数を入れられない）。
// 破棄のごみ箱は始めた人と管理者以上だけ（始めていないアルバイトには出ない）。
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, completeStocktake, inviteAndJoinStaff, startAnotherStocktakeToday, overwriteQty, qtyCell } from './helpers.js'

test('ひとりで始めた棚卸にスタッフが入ると同期し、オーナーの完了でスタッフの棚卸も閉じる', async ({ browser }) => {
  const ownerCtx = await browser.newContext()
  const owner = await ownerCtx.newPage()
  acceptDialogs(owner)
  await registerStore(owner)
  await startFirstStocktake(owner)
  await addItemWithQty(owner, 'トマト', 7)
  await completeStocktake(owner)
  const { ctx: staffCtx, page: staff } = await inviteAndJoinStaff(browser, owner, '鈴木')

  // オーナーが「ひとりで始める」（招待しない）
  await startAnotherStocktakeToday(owner)
  await overwriteQty(owner, 'トマト', 4)
  await expect(owner.locator('.discard-btn')).toBeVisible()

  // スタッフはホームの「棚卸」から同じ棚卸に入る → オーナーの数が届いている
  await staff.reload()
  await staff.getByText('棚卸', { exact: true }).first().click()
  const guide = staff.getByRole('button', { name: 'はじめる' })
  if (await guide.isVisible({ timeout: 3000 }).catch(() => false)) await guide.click()
  await expect(qtyCell(staff, 'トマト')).toHaveText(/^\s*4\b/)
  await expect(staff.locator('.discard-btn')).toHaveCount(0)

  // オーナーの入力がそのまま届く
  await overwriteQty(owner, 'トマト', 6)
  await expect(qtyCell(staff, 'トマト')).toHaveText(/^\s*6\b/)

  // オーナーが完了 → スタッフの棚卸も閉じてホームへ（完了を送り直さない・入力できない）
  await completeStocktake(owner)
  await expect(staff.getByText('棚卸が完了しました ✓')).toBeVisible()
  await expect(staff.locator('.ht-grid').first()).toBeVisible()
  await expect(qtyCell(staff, 'トマト')).toHaveCount(0)

  await staffCtx.close()
  await ownerCtx.close()
})
