/** 業務の登録・編集（FormPage・DayPane・WorkTiles）をテストから操作する */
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
/** 下の帯の6つの設定。tiles は使えるものだけ。value は決めた中身の言葉 */
export const tile = label => [...(group('設定')?.querySelectorAll('button') ?? [])].find(b => b.querySelector('span').textContent === label)
export const tiles = () => [...(group('設定')?.querySelectorAll('button:enabled span') ?? [])].map(x => x.textContent)
export const value = label => tile(label)?.querySelector('i').textContent
export const panel = () => sheet().querySelector('[data-panel]')
/** 「日付」の中で選ぶもの（日付・終わる日・繰り返し・変える範囲）。決めた中身の言葉は slotValue */
export const slot = label => [...(group('決めるもの')?.querySelectorAll('button') ?? [])].find(b => b.querySelector('span').textContent === label)
export const slotValue = label => slot(label)?.querySelector('b').textContent
/** 設定を1つ開く。「日付」の中のものは、日付を開いてから選ぶ */
export async function show(label) {
  if (!slot(label) && tile(label)) return click(tile(label))
  if (!slot(label)) await click(group('設定').querySelector('[data-k=day]'))
  if (slot(label)) await click(slot(label))
}
export const times = () => [...sheet().querySelectorAll('input[type=time]')]
/** その日付のカレンダーの日。出ている月に無ければ、次か前の月へ */
export async function dayCell(label, k) {
  await show(label)
  const cell = () => panel().querySelector(`.jm-c[data-date="${k}"]:not(.out)`)
  const first = panel().querySelector('.jm-c[data-date]:not(.out)').dataset.date
  if (!cell()) await click(panel().querySelector(`[aria-label="${k < first ? '前の月' : '次の月'}"]`))
  return cell()
}
export const pickDay = async (label, k) => click(await dayCell(label, k))
/** サブタスク・チェック表の項目 */
export const itemTexts = () => [...sheet().querySelectorAll('.ie-r input')].map(e => e.value)
export async function addItem(text) { await type(sheet().querySelector('.ie-a input'), text); await click(btn('追加', sheet().querySelector('.ie-a'))) }
