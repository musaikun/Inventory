// 端末の戻るは、開いているものを1枚ずつ閉じて最後はホーム → 終了の確認（User報告 2026-12-05「一回分しか戻らない」）。
// 続けて戻る（間にタップなし）でも途中でアプリを離れない。履歴には開いている層の名前の並びを持たせる（nav.js）。
// 再読み込みは開いていた画面のまま（User 2026-12-05）
import { test, expect } from '@playwright/test'
import { PIN, acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, completeStocktake } from './helpers.js'
import { openStockTab, openItemSheet } from './stockHelpers.js'

const keys = page => page.evaluate(() => history.state?.keys ?? null)
async function back(page) { await page.goBack(); await page.waitForTimeout(400) }

test('品目・在庫 → 品目 を開いて続けて戻る: 品目 → 品目・在庫 → ホーム → 終了の確認', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page)
  await startFirstStocktake(page)
  await addItemWithQty(page, 'トマト', 3)
  await completeStocktake(page)
  await openStockTab(page)
  await openItemSheet(page, 'トマト')
  expect((await keys(page)).slice(0, 2)).toEqual(['sub:sessions', 'item:トマト'])   // 開いた順に並ぶ

  await back(page)
  await expect(page.locator('.is-sheet')).toHaveCount(0)
  await expect(page.locator('section.sub[aria-label="品目・在庫"]')).toBeVisible()
  await back(page)
  await expect(page.locator('section.sub[aria-label="品目・在庫"]')).toBeHidden()
  await back(page)
  await expect(page.getByText('アプリを終了しますか？')).toBeVisible()
  expect(await page.evaluate(() => !history.state?.root)).toBe(true)   // まだ受け皿の上（離れていない）
  await back(page)                                // 確認が出ている間の戻る＝やめる
  await expect(page.getByText('アプリを終了しますか？')).toHaveCount(0)
})

test('業務を開いて戻るとホーム、続けて戻ると終了の確認', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page)
  await page.locator('.ht-modes').getByRole('tab', { name: 'ホーム', exact: true }).dispatchEvent('click'); await page.waitForTimeout(600)
  await page.locator('.ht-fab.cal').click()
  await expect(page.locator('section.sub[aria-label="業務"]')).toBeVisible()
  await back(page)
  await expect(page.locator('section.sub[aria-label="業務"]')).toHaveCount(0)
  await back(page)
  await expect(page.getByText('アプリを終了しますか？')).toBeVisible()
})

test('スタッフ → 人 を開いて続けて戻る: 人 → スタッフ一覧 → ホーム → 終了の確認', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page)
  await page.locator('.ht-modes').getByRole('tab', { name: 'メニュー' }).dispatchEvent('click'); await page.waitForTimeout(600)
  await page.locator('.ht-sc', { hasText: 'スタッフ' }).click()
  await page.locator('.sp2-p').first().click()
  await expect(page.locator('.sp2-back')).toHaveText('スタッフ')
  await back(page)
  await expect(page.locator('.sp2-back')).toHaveText('戻る')
  await back(page)
  await expect(page.locator('.sp2')).toHaveCount(0)
  await back(page)
  await expect(page.getByText('アプリを終了しますか？')).toBeVisible()
})

test('再読み込みは開いていた画面のまま: スタッフ → 人 で再読み込み → 戻るも続けて効く', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page)
  await page.locator('.ht-modes').getByRole('tab', { name: 'メニュー' }).dispatchEvent('click'); await page.waitForTimeout(600)
  await page.locator('.ht-sc', { hasText: 'スタッフ' }).click()
  await page.locator('.sp2-p').first().click()
  await expect(page.locator('.sp2-back')).toHaveText('スタッフ')

  await page.reload()
  await expect(page.locator('.sp2-back')).toHaveText('スタッフ')
  await back(page)
  await expect(page.locator('.sp2-back')).toHaveText('戻る')
  await back(page)
  await expect(page.locator('.sp2')).toHaveCount(0)
})

test('再読み込みは開いていた画面のまま: 業務のカレンダー・その日', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page)
  await page.locator('.ht-modes').getByRole('tab', { name: 'ホーム', exact: true }).dispatchEvent('click'); await page.waitForTimeout(600)
  await page.locator('.ht-fab.cal').click()
  await expect(page.locator('section.sub[aria-label="業務"]')).toBeVisible()

  await page.reload()
  await expect(page.locator('section.sub[aria-label="業務"]')).toBeVisible()
  await expect(page.locator('.jp-main.cal')).toHaveCount(1)   // カレンダーのまま
  await page.locator('.jm-c.today').click()                    // 日を押すとその日（一覧のタブはやめた・D-070）
  await expect(page.locator('.jp-main.list')).toHaveCount(1)
  await page.reload()
  await expect(page.locator('.jp-main.list')).toHaveCount(1)   // その日のまま
  await back(page)
  await expect(page.locator('.jp-main.cal')).toHaveCount(1)    // 戻るはカレンダーへ
  await back(page)
  await expect(page.locator('section.sub[aria-label="業務"]')).toHaveCount(0)
})

// User報告 2026-12-06: 設定 → 店名（その場で直す）→ 戻る で、設定に戻らずホームへ行っていた
test('設定 → 店名を直す → 戻る は直すのをやめて設定のまま', async ({ page }) => {
  acceptDialogs(page)
  await registerStore(page)
  await page.locator('.ht-modes').getByRole('tab', { name: 'メニュー' }).dispatchEvent('click'); await page.waitForTimeout(600)
  await page.locator('.ht-sc', { hasText: '設定' }).click()
  await page.locator('.stp .sl-it', { hasText: '店名' }).click()
  await expect(page.locator('.stp .sl-edit')).toHaveCount(1)
  await back(page)
  await expect(page.locator('.stp .sl-edit')).toHaveCount(0)
  await expect(page.locator('.stp')).toBeVisible()
  await back(page)
  await expect(page.locator('.stp')).toHaveCount(0)
})

// User報告 2027-01-01: 設定からログアウトすると、次のログインが設定から始まっていた
test('メニュー → 設定 でログアウトしても、次のログインはホームから', async ({ page }) => {
  acceptDialogs(page)
  const code = await registerStore(page)
  await page.locator('.ht-modes').getByRole('tab', { name: 'メニュー' }).dispatchEvent('click'); await page.waitForTimeout(600)
  await page.locator('.ht-sc', { hasText: '設定' }).click()
  await page.getByRole('button', { name: 'ログアウト', exact: true }).click()
  await page.getByRole('button', { name: 'ログアウト', exact: true }).last().click()
  // helpers の login は読み込み直すので使わない（続けて同じ画面でログインする）
  await page.getByText('ログイン・店舗の登録').click()
  await page.getByPlaceholder('例：ABCDEF').first().fill(code)
  await page.getByPlaceholder('●●●●●●', { exact: true }).first().fill(PIN)
  await page.getByRole('button', { name: /ログイン/ }).last().click()
  await expect(page.locator('.ht-modes').getByRole('tab', { name: 'ホーム', exact: true })).toHaveAttribute('aria-selected', 'true')
  await page.waitForTimeout(800)   // 開き直しは読み込みの後に来る
  await expect(page.locator('.stp')).toHaveCount(0)
})
