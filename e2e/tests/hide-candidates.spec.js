// 棚卸の行スワイプ（右＝あとで数える・左＝0）と、非表示の候補 → 品目整理の「非表示」で隠す（D-067・User 2026-12-05）
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, completeStocktake, qtyCell } from './helpers.js'
import { swipe } from './stockHelpers.js'

test('棚卸: 左へ払うと0、右へ払うとあとで数える。候補に挙げた品目を品目整理でまとめて隠す', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page)
  await startFirstStocktake(page)
  await addItemWithQty(page, 'トマト', 3)
  await addItemWithQty(page, 'なす', 2)
  const row = n => page.locator(`.item-row[data-item="${n}"]`)

  await swipe(row('トマト'), -200)
  // もう数が入っているので確かめる
  await expect(page.getByText('「トマト」を 0 にしますか？')).toBeVisible()
  await page.getByRole('button', { name: '0 にする' }).click()
  await expect(page.getByText('トマト を 0 にしました')).toBeVisible()
  await expect(qtyCell(page, 'トマト')).toContainText('0')

  await swipe(row('なす'), 200)
  await expect(row('なす').locator('.recount-flag-badge')).toBeVisible()

  // 数えている最中に要らない品目を見つけた → 入力の画面から候補に残す
  await page.waitForTimeout(500)
  await row('なす').locator('.td-name').click()
  await page.getByRole('button', { name: '非表示の候補にする' }).click()
  await expect(page.getByRole('button', { name: '非表示の候補', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'キャンセル' }).first().click()
  await completeStocktake(page)

  const peek = page.getByRole('button', { name: 'メニューへ' })
  if (await peek.isVisible().catch(() => false)) { await peek.click(); await page.waitForTimeout(600) }
  const card = page.locator('.ht-sc', { hasText: '品目整理' })
  await expect(card.locator('.ht-bd')).toHaveText('非表示候補 1')
  await card.click()
  await page.locator('.ht-sh-b', { hasText: '非表示' }).click()
  await expect(page.locator('.hm-pane[data-k="cand"] .hm-row')).toContainText('なす')
  await page.locator('.hm-pane[data-k="cand"] .hm-row', { hasText: 'なす' }).locator('input').check()
  await page.locator('.hm-pane[data-k="cand"]').getByRole('button', { name: /非表示にする/ }).click()
  // 在庫が残っている（2個）ので確かめる
  await expect(page.getByText('在庫が残っている品目があります')).toBeVisible()
  await page.getByRole('button', { name: '非表示にする', exact: true }).last().click()
  await expect(page.locator('.hm-pane[data-k="cand"]')).toContainText('非表示の候補はありません')
  await page.locator('.hm-tabs').getByRole('tab', { name: /非表示中/ }).click()
  await expect(page.locator('.hm-pane[data-k="hidden"] .hm-row')).toContainText('なす')
})

test('棚卸: 長押しでまとめて選び、数を入れる・あとで数える', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page)
  await startFirstStocktake(page)
  await addItemWithQty(page, 'トマト', 3)
  await addItemWithQty(page, 'なす', 2)
  await addItemWithQty(page, '塩', 1)
  const row = n => page.locator(`.item-row[data-item="${n}"]`)

  // 右クリック（＝長押し）→ 何をまとめてするか選ぶ → 品目を押して選ぶ → 帯で決める
  await row('トマト').locator('.td-name').click({ button: 'right' })
  await page.locator('.bk-sheet .bk-b', { hasText: '数を入れる' }).click()
  await row('なす').locator('.td-name').click()
  await page.locator('.bk-go').click()
  await page.locator('.cf-input').fill('5')
  await page.locator('.cf-acts .cf-btn.pri').click()
  // もう数が入っている品目はまとめて1回だけ確かめる
  await expect(page.getByText('2品目はもう数が入っています')).toBeVisible()
  await page.getByRole('button', { name: '書き換える' }).click()
  await expect(page.getByText('2品目を 5 にしました')).toBeVisible()
  await expect(qtyCell(page, 'トマト')).toContainText('5')
  await expect(qtyCell(page, 'なす')).toContainText('5')
  await expect(qtyCell(page, '塩')).toContainText('1')

  await page.waitForTimeout(500)
  await row('塩').locator('.td-name').click({ button: 'right' })
  await page.locator('.bk-sheet .bk-b', { hasText: 'あとで数える' }).click()
  await page.locator('.bk-go').click()
  await expect(row('塩').locator('.recount-flag-badge')).toBeVisible()
})
