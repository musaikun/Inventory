// 在庫タブ・品目シートの操作（ITEM-001 の前に足した E2E 用）
import { expect } from '@playwright/test'

/** ホームのメニューから在庫へ（下のタブはやめた・2026-11-28） */
export async function openStockTab(page) {
  // すでに在庫が開いていればそのまま（ホームのメニューは在庫の下に隠れている）
  if (!(await page.locator('section.sub[aria-label="品目・在庫"]').isVisible())) {
    const other = page.locator('section.sub:visible :is(.sub-back, .wd-back)')
    if (await other.count()) await other.click()
    await page.locator('.ht-sc', { has: page.locator('b', { hasText: /^品目・在庫$/ }) }).click()
  }
  await expect(page.getByPlaceholder('品目名で絞り込み')).toBeVisible()
}

/** 在庫タブの品目の行（品目名の行） */
export function stockRow(page, item) {
  // 名前が一致する行だけ（「トマト」で「ミニトマト」の行を拾わない）
  return page.locator('tr').filter({ has: page.locator('.sp-cell') }).filter({ has: page.getByText(item, { exact: true }) }).first()
}

/** 在庫タブの数の欄 */
export function stockCell(page, item) {
  return stockRow(page, item).locator('.sp-cell')
}

/** 行を押して品目シートを開く */
export async function openItemSheet(page, item) {
  await stockRow(page, item).locator('td').first().click()
  await expect(page.locator('.is-sheet')).toBeVisible()
}

/** 品目シートの「入れる（in）・減らす（out）」→ 在庫の画面のテンキーで数を入れる（まだ記録しない・D-050）。品目シートは閉じる */
export async function padMove(page, kind, qty) {
  await page.locator('.is-adj').getByRole('button', { name: kind === 'in' ? '入れる' : '減らす' }).click()
  const sheet = page.locator('.sq')
  for (const ch of String(qty)) await sheet.locator('.numpad-btn', { hasText: new RegExp(`^${ch}$`) }).click()
  await sheet.locator('.sq-btn.pri').click()
  await expect(sheet).toHaveCount(0)
}

/** 在庫の画面の下の帯の「記録」 */
export async function recordMoves(page) {
  await page.locator('.sp-bar-go').click()
  await expect(page.locator('.sp-bar')).toHaveCount(0)
}

/** 品目シートを閉じる（右上の ✕） */
export async function closeItemSheet(page) {
  await page.locator('.is-sheet .is-x').click()
  await expect(page.locator('.is-sheet')).toHaveCount(0)
}

/** 要素の上で指を横に動かす（touchstart → touchmove × n → touchend）。dx が負なら左へ */
export async function swipe(locator, dx, { steps = 8 } = {}) {
  await locator.evaluate(async (el, { dx, steps }) => {
    const r = el.getBoundingClientRect()
    const x0 = r.left + r.width * (dx < 0 ? 0.8 : 0.2), y = r.top + r.height / 2
    const t = x => new Touch({ identifier: 1, target: el, clientX: x, clientY: y, pageX: x, pageY: y })
    const fire = (type, x) => el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t(x)], targetTouches: type === 'touchend' ? [] : [t(x)], changedTouches: [t(x)] }))
    fire('touchstart', x0)
    for (let i = 1; i <= steps; i++) { fire('touchmove', x0 + dx * i / steps); await new Promise(r => setTimeout(r, 16)) }
    fire('touchend', x0 + dx)
  }, { dx, steps })
}
