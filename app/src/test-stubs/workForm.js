/** 業務の登録・編集（SheetForm・DayPick・WorkTiles）をテストから操作する */
import { nextTick } from 'vue'

export const tick = async () => { for (let i = 0; i < 6; i++) await nextTick() }
export async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
export async function type(el, v) { el.value = v; el.dispatchEvent(new Event('input')); await tick() }
export async function set(el, v) { el.value = v; el.dispatchEvent(new Event('change')); await tick() }
export async function check(el, on = true) { el.checked = on; el.dispatchEvent(new Event('change')); await tick() }
export const sheet = () => document.body.querySelector('.wf')
export const btn = (label, root = document.body) => [...root.querySelectorAll('button')].find(b => b.textContent.includes(label))
export const title = () => sheet().getAttribute('aria-label')
export const nameIn = () => sheet().querySelector('.wf-t')
export const go = () => sheet().querySelector('.wf-ok')
export const cancel = () => sheet().querySelector('footer button')
export const why = () => sheet().querySelector('.wf-why')?.textContent ?? ''
export const err = () => sheet().querySelector('.wf-err')?.textContent ?? ''
/** 選ぶボタンのまとまり（日付・担当・いつ など） */
export const group = label => sheet().querySelector(`[role=group][aria-label="${label}"]`)
export const chosen = label => [...(group(label)?.querySelectorAll('[aria-pressed=true]') ?? [])].map(b => b.textContent.trim())
/** 「必要なら」のボタン。value は決めた中身の言葉 */
export const tile = label => [...(group('必要なら')?.querySelectorAll('button') ?? [])].find(b => b.querySelector('span').textContent === label)
export const tiles = () => [...(group('必要なら')?.querySelectorAll('span') ?? [])].map(x => x.textContent)
export const value = label => tile(label)?.querySelector('i').textContent
export const panel = () => sheet().querySelector('[data-panel]')
export const times = () => [...sheet().querySelectorAll('input[type=time]')]
/** 「日を選ぶ」からカレンダーの日を押す。今月に無ければ次・前の月へ */
export async function dayCell(label, k, way = '次の月') {
  const box = () => document.body.querySelector(`.dp-bg [aria-label="${label}"]`)
  if (!box()) await click(group(label).querySelector('[data-day-open]'))
  const cell = () => box().querySelector(`.jm-c[data-date="${k}"]:not(.out)`)
  if (!cell()) await click(box().querySelector(`[aria-label="${way}"]`))
  return cell()
}
export const pickDay = async (label, k) => click(await dayCell(label, k))
/** チェック表の項目 */
export const itemTexts = () => [...sheet().querySelectorAll('.ie-r input')].map(e => e.value)
export async function addItem(text) { await type(sheet().querySelector('[aria-label="項目を書く"]'), text); await click(btn('足す', sheet())) }
