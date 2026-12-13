// 棚卸・発注の画面の数量の確認（components/SessionQtySheet.vue）。中のシートは差し替え、
// 発注か棚卸かで出すシートを選ぶこと・品目の名前を添えて App へ返すことを見る。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const seen = vi.hoisted(() => ({ props: null, emit: null }))
const stub = (name) => ({
  name, props: { ingredient: String, existingStock: null, decidedNone: Boolean, isFlagged: Boolean, slide: String },
  emits: ['confirm', 'note', 'toggle-flag'],
  setup(props, { emit }) { seen.props = props; seen.emit = emit; seen.name = name; return () => h('div', { class: name }) },
})
vi.mock('./OrderSheet.vue', () => ({ default: stub('order-sheet') }))
vi.mock('./ConfirmModal.vue', () => ({ default: stub('confirm-modal') }))
const st = await import('../composables/sessionScreenState.js')
const { useInventory } = await import('../composables/useInventory.js')
const { default: SessionQtySheet } = await import('./SessionQtySheet.vue')

let app, host, ev
async function mount() {
  ev = []
  host = document.createElement('div')
  const on = (n) => (...a) => ev.push([n, ...a])
  app = createApp({ render: () => h(SessionQtySheet, { slide: 'next', onConfirm: on('confirm'), onNote: on('note'), onToggleFlag: on('flag') }) })
  app.mount(host)
  await nextTick()
}
beforeEach(() => { st.resetSessionScreenState(); seen.name = null })
afterEach(() => app?.unmount())

describe('SessionQtySheet', () => {
  it('何も開いていなければ何も出さない', async () => {
    await mount()
    expect(seen.name).toBe(null)
  })

  it('棚卸は ConfirmModal。印の切り替えとメモは品目の名前を添えて返す', async () => {
    useInventory().recountFlags.トマト = true
    st.confirmState.value = { ingredient: 'トマト', qty: 2, unit: '個' }
    await mount()
    expect(seen.name).toBe('confirm-modal')
    expect(seen.props.isFlagged).toBe(true)
    expect(seen.props.slide).toBe('next')
    seen.emit('toggle-flag', false); seen.emit('note', 'メモ'); seen.emit('confirm', 3, '個')
    expect(ev).toEqual([['flag', 'トマト', false], ['note', 'トマト', 'メモ'], ['confirm', 3, '個']])
    delete useInventory().recountFlags.トマト
  })

  it('発注は OrderSheet。発注なしの印を渡す', async () => {
    st.orderNone.value = ['なす']
    st.confirmState.value = { ingredient: 'なす', orderMode: true }
    await mount()
    expect(seen.name).toBe('order-sheet')
    expect(seen.props.decidedNone).toBe(true)
  })
})
