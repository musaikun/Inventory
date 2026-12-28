// グループの開閉の細かい決まり（REF-001 で TS へ移す前に今の動きを留めた）。
// 人が開閉した並びは自動で開き直さない・全部閉じるは今の並びだけ・絞り込んだら開く・別の棚卸へ切り替えたら読み直す。
import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { seen } from '../test-stubs/seen.js'

let app = null, host = null, props = null
const tick = async () => { for (let i = 0; i < 3; i++) await nextTick() }
async function mount(extra = {}) {
  const { default: Table } = await import('./InventoryTable.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  props = reactive({ inventory: {}, filledCount: 0, configSource: four, ...extra })
  app = createApp({ render: () => h(Table, { ...props }) })
  app.mount(host)
  await tick()
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; localStorage.clear(); sessionStorage.clear() })

const four = {
  order: ['にんじん', 'ごぼう', '豚バラ', 'ラップ'],
  categories: { にんじん: '野菜', ごぼう: '根菜', 豚バラ: '肉', ラップ: '資材' },
  axisNames: ['場所', ''], axisGroupsA: ['冷蔵', '棚'],
  tagsA: { にんじん: ['冷蔵'], ごぼう: ['棚'], 豚バラ: ['冷蔵'], ラップ: ['棚'] },
}
const three = { ...four, order: ['にんじん', 'ごぼう', '豚バラ'] }   // 資材が無くなって3グループ

const click = async el => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const group = label => host.querySelector(`tr.group-header-row[data-glabel="${label}"]`)
const arrows = () => Object.fromEntries([...host.querySelectorAll('tr.group-header-row')].map(r => [r.dataset.glabel, seen(r.querySelector('.cat-arrow'))]))
const seg = label => [...host.querySelectorAll('.seg-btn')].find(b => b.textContent.includes(label))

describe('人が開閉した並びは自動で開き直さない', () => {
  it('グループを1つ開け閉めしたあと3つに減っても、全部は開かない', async () => {
    await mount()
    await click(group('肉'))
    props.configSource = three
    await tick()
    expect(arrows()).toEqual({ 根菜: '[right]', 肉: '[down]', 野菜: '[right]' })
  })

  it('全部閉じたあと3つに減っても開かない', async () => {
    await mount()
    await click(host.querySelector('thead tr'))   // 全部開く
    await click(host.querySelector('thead tr'))   // 全部閉じる
    props.configSource = three
    await tick()
    expect(Object.values(arrows()).every(a => a === '[right]')).toBe(true)
  })
})

describe('全部閉じる', () => {
  it('今の並びのグループだけ閉じる。ほかの並びで開いたグループは開いたまま', async () => {
    await mount()
    await click(group('肉'))
    await click(seg('場所'))
    await click(host.querySelector('thead tr'))   // 場所で全部開く
    await click(host.querySelector('thead tr'))   // 場所で全部閉じる
    await click(seg('分類'))
    expect(arrows().肉).toBe('[down]')
  })

  it('グループが1つも無ければ「全部開いている」と示す', async () => {
    await mount({ configSource: { order: [], categories: {}, axisNames: ['', ''] } })
    expect(host.querySelector('.th-toggle').getAttribute('aria-expanded')).toBe('true')
  })
})

describe('親の絞り込み', () => {
  it('絞り込みに切り替えたら全部開く（閉じたグループに隠れて何も無いように見せない）', async () => {
    await mount()
    expect(Object.values(arrows()).every(a => a === '[right]')).toBe(true)
    props.itemFilter = () => true
    await tick()
    expect(Object.values(arrows()).every(a => a === '[down]')).toBe(true)
  })
})

describe('開閉の保存', () => {
  it('同じ画面のまま別の棚卸へ切り替えたら、その棚卸の開閉を読み直す', async () => {
    sessionStorage.setItem(STORAGE_KEYS.tableOpen, JSON.stringify({ key: 'sess-2', open: ['category\u0000肉'], touched: ['category'] }))
    await mount({ openStateKey: 'sess-1' })
    expect(arrows().肉).toBe('[right]')
    props.openStateKey = 'sess-2'
    await tick()
    expect(arrows().肉).toBe('[down]')
  })
})
