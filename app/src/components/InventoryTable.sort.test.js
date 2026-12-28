// 並べ替えの選び方: ＋で並び替えを足す（名前を訊く・同じ名前は付けない・足したらその並びで振り分けへ）、
// 選んでいる並び替えが無くなったときの戻り方（REF-001 で TS へ移す前に今の動きを留めた）。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import { seen } from '../test-stubs/seen.js'

const ask = vi.hoisted(() => ({ answer: '', calls: [], notes: [] }))
vi.mock('../composables/askConfirm.js', () => ({
  askText: async (opts) => { ask.calls.push(opts); return ask.answer },
  notify: (m) => { ask.notes.push(m) },
}))

let app = null, host = null, cfg, props
const tick = async () => { for (let i = 0; i < 4; i++) await nextTick() }
async function mount(extra = {}) {
  const { default: Table } = await import('./InventoryTable.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  props = reactive({ inventory: {}, filledCount: 0, ...extra })
  app = createApp({ render: () => h(Table, { ...props }) })
  app.mount(host)
  await tick()
}
beforeEach(async () => {
  localStorage.clear()
  vi.resetModules()
  ask.answer = ''; ask.calls = []; ask.notes = []
  const { useConfig } = await import('../composables/useConfig.js')
  cfg = useConfig()
  cfg.setEmptyList()
  cfg.addItem('トマト', 0, '野菜', '個')
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null })

const click = async el => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const sortLabels = () => [...host.querySelectorAll('.toolbar .seg-group')[0].querySelectorAll('.seg-btn')].map(b => seen(b).replace('[pencil]', '').trim())
const active = () => host.querySelector('.toolbar .seg-group .seg-btn.active')?.firstChild.textContent.trim()

describe('並び替えを足す', () => {
  it('名前を訊き、足したらその並びにして振り分けへ。1つ目が空いていれば1つ目', async () => {
    const { showAxisAssign, axisAssignInitial } = await import('../composables/appMenuState.js')
    await mount()
    ask.answer = '場所'
    await click(host.querySelector('.seg-add'))
    expect(ask.calls[0]).toMatchObject({ title: '並び替えの名前', placeholder: '例：場所・仕入先', ok: '追加する' })
    expect(ask.calls[0].validate('棚')).toBe('')
    expect(sortLabels()).toEqual(['分類', '場所', '[plus]'])
    expect(active()).toBe('場所')
    expect(showAxisAssign.value).toBe(true)
    expect(axisAssignInitial.value).toBe(0)
  })

  it('1つ目があれば2つ目に足す。もう一方と同じ名前は訊く画面で止める。2つ埋まれば＋を出さない', async () => {
    const { axisAssignInitial } = await import('../composables/appMenuState.js')
    cfg.setAxisName(0, '場所')
    await mount()
    ask.answer = '仕入先'
    await click(host.querySelector('.seg-add'))
    expect(ask.calls[0].validate('場所')).toBe('その名前は既に使われています')
    expect(ask.calls[0].validate('仕入先')).toBe('')
    expect(active()).toBe('仕入先')
    expect(axisAssignInitial.value).toBe(1)
    expect(host.querySelector('.seg-add')).toBeNull()
  })

  it('名前を入れずにやめたら何もしない', async () => {
    const { showAxisAssign } = await import('../composables/appMenuState.js')
    await mount()
    await click(host.querySelector('.seg-add'))
    expect(sortLabels()).toEqual(['分類', '[plus]'])
    expect(showAxisAssign.value).toBe(false)
  })

  it('付けられなかったら知らせて、並びは変えない', async () => {
    cfg.setAxisName(1, '場所')
    await mount()
    ask.answer = '場所'
    await click(host.querySelector('.seg-add'))
    expect(ask.notes).toEqual(['その名前は既に使われています'])
    expect(active()).toBe('分類')
  })
})

describe('選んでいる並び替えが無くなったとき', () => {
  it('導線が無くなれば分類の並びに戻る', async () => {
    const base = { order: ['トマト'], categories: { トマト: '野菜' }, axisNames: ['', ''] }
    await mount({ configSource: { ...base, axisGroupsR: ['入口'], tagsR: { トマト: ['入口'] } } })
    expect(active()).toBe('導線')
    props.configSource = base
    await tick()
    expect(host.querySelector('tr.group-header-row').dataset.glabel).toBe('野菜')
  })

  it('名前を消した並び替えはグループにしない（品目リストの順）', async () => {
    cfg.setAxisName(0, '場所')
    await mount()
    await click([...host.querySelectorAll('.seg-btn')].find(b => b.textContent.includes('場所')))
    expect(host.querySelector('tr.group-header-row')).not.toBeNull()
    cfg.setAxisName(0, '')
    await tick()
    expect(host.querySelector('tr.group-header-row')).toBeNull()
    expect(host.querySelector('.item-row[data-item="トマト"]')).not.toBeNull()
    expect(host.querySelector('thead tr').classList.contains('thead-toggle')).toBe(false)
  })
})
