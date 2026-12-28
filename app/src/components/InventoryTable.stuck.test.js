// 開いているグループの帯を上に固定する（User決定 2026-10-17）。
// 見出しの下へ隠れた「開いている」グループの帯を出し、次の帯が来たらその分だけ押し上げる。
// 帯を押すとそのグループを閉じ、閉じた帯が見出しのすぐ下に来るまで戻す（REF-001 で TS へ移す前に今の動きを留めた）。
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { seen } from '../test-stubs/seen.js'

let app = null, host = null
let tops = {}                // 帯の名前 → 画面の上からの位置
const THEAD_H = 30
const tick = async () => { for (let i = 0; i < 3; i++) await nextTick() }
const frame = () => new Promise(r => requestAnimationFrame(() => r()))
function rect(top, height) { return { top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON() {} } }

// jsdom には CSS.escape が無い（帯の名前は記号を含まないので、そのまま返せば足りる）
globalThis.CSS ??= { escape: v => String(v) }

beforeEach(() => {
  tops = {}
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
    if (this.classList.contains('inv-scroll')) return rect(0, 400)
    if (this.tagName === 'THEAD') return rect(0, THEAD_H)
    const g = this.dataset?.glabel
    if (g != null && g in tops) return rect(tops[g], 38)
    return rect(1000, 0)
  })
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear() })

async function mount(props = {}) {
  const { default: Table } = await import('./InventoryTable.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(Table, {
    inventory: {}, filledCount: 0, fillHeight: true,
    // 3グループなので最初から開いている。分類の名前の順: 根菜・肉・野菜
    configSource: { order: ['にんじん', 'ごぼう', '豚バラ'], categories: { にんじん: '野菜', ごぼう: '根菜', 豚バラ: '肉' }, axisNames: ['', ''] },
    ...props,
  }) })
  app.mount(host)
  await tick()
}
const scroller = () => host.querySelector('.inv-scroll')
async function scroll() { scroller().dispatchEvent(new Event('scroll')); await frame(); await tick() }
const band = () => host.querySelector('.stuck-band')

describe('上に固定する帯', () => {
  it('見出しの下へ隠れた開いているグループを出し、次の帯が近づいた分だけ押し上げる', async () => {
    await mount()
    tops = { 根菜: -200, 肉: -50, 野菜: 50 }
    await scroll()
    expect(band()?.querySelector('.cat-label').textContent.trim()).toBe('肉')
    expect(host.querySelector('.stuck-wrap').style.top).toBe(`${THEAD_H}px`)
    expect(band().style.transform).toBe('translateY(-18px)')   // 次の帯まで 20px、帯の高さ 38px
    tops = { 根菜: -200, 肉: -50, 野菜: 300 }
    await scroll()
    expect(band().style.transform).toBe('translateY(0px)')
  })

  it('まだ見出しの下に隠れていなければ出さない。最後の帯でも押し上げない', async () => {
    await mount()
    tops = { 根菜: 30, 肉: 100, 野菜: 200 }      // ちょうど見出しの下端は、まだ隠れていない
    await scroll()
    expect(band()).toBeNull()
    tops = { 根菜: -300, 肉: -200, 野菜: -100 }
    await scroll()
    expect(band().querySelector('.cat-label').textContent.trim()).toBe('野菜')
    expect(band().style.transform).toBe('translateY(0px)')
  })

  it('閉じているグループ・高さの決まっていない表・プレビューでは出さない', async () => {
    await mount()
    host.querySelector('tr.group-header-row[data-glabel="肉"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await tick()
    tops = { 根菜: -200, 肉: -50, 野菜: 50 }
    await scroll()
    expect(band()).toBeNull()
    app.unmount(); host.remove()
    await mount({ fillHeight: false })
    tops = { 根菜: -200, 肉: -50, 野菜: 50 }
    await scroll()
    expect(band()).toBeNull()
    app.unmount(); host.remove()
    await mount({ preview: true })
    tops = { 根菜: -200, 肉: -50, 野菜: 50 }
    await scroll()
    expect(band()).toBeNull()
  })

  it('帯を押すとそのグループを閉じ、閉じた帯が見出しのすぐ下に来るまで戻す', async () => {
    await mount()
    let top = 500
    Object.defineProperty(scroller(), 'scrollTop', { get: () => top, set: v => { top = v }, configurable: true })
    tops = { 根菜: -200, 肉: -50, 野菜: 50 }
    await scroll()
    band().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await tick()
    expect(seen(host.querySelector('tr.group-header-row[data-glabel="肉"] .cat-arrow'))).toBe('[right]')
    expect(top).toBe(500 + (-50) - 0 - THEAD_H)
    expect(band()).toBeNull()                    // 閉じたので出さない
  })

  it('行が変わったら（絞り込みなど）、動かさなくても帯を選び直す', async () => {
    await mount()
    tops = { 根菜: -200, 肉: -50, 野菜: 50 }
    await scroll()
    expect(band()).not.toBeNull()
    tops = { 根菜: 100, 肉: 200, 野菜: 300 }
    ;[...host.querySelectorAll('button')].find(b => b.textContent.trim() === '未入力').click()
    await tick()
    expect(band()).toBeNull()
  })
})
