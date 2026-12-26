// 変更の記録: チェック表は、チェック1つごとの記録を初めは隠す。marks=0 を知らないサーバーでも、編集が見つかるまで先を読む
import { it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const H = vi.hoisted(() => ({ calls: [], all: [], old: false }))
vi.mock('../composables/useStore.js', async () => ({
  shopCode: (await import('vue')).ref('T1'),
  loadChangesFromD1: async q => {
    H.calls.push(q)
    return { changes: H.all.filter(r => (!q.before || r.seq < q.before) && (H.old || q.marks !== false || r.action !== 'mark')).slice(0, q.limit) }
  },
}))
vi.mock('../composables/useConfig.js', () => ({ useConfig: () => ({ config: {}, revertItemFields: () => false }) }))
vi.mock('../composables/useAuth.js', () => ({ can: () => false }))
vi.mock('../composables/askConfirm.js', () => ({ askConfirm: async () => false }))
vi.mock('../composables/useTasks.js', () => ({ taskById: () => null, editTask: () => null, setTaskNote: () => null, restoreTask: () => null, canEditTask: () => false, canNoteTask: () => false, canRestoreTask: () => false }))

let app, host
const settle = async () => { for (let i = 0; i < 12; i++) await nextTick() }
const actions = () => [...host.querySelectorAll('.cl-row')].map(r => r.dataset.action)
async function mount(props) {
  vi.resetModules()
  const { default: C } = await import('./ChangeLog.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(C, { folded: false, ...props }) }); app.mount(host); await settle()
}
const row = (seq, action) => ({ seq, action, target: 'checklist', id: 'c1', at: '2026-12-26T00:00:00.000Z', by: '田中', changes: { name: ['a', 'b'] } })
beforeEach(() => {
  H.calls = []; H.old = false
  H.all = [...Array.from({ length: 250 }, (_, i) => row(1000 - i, 'mark')), row(5, 'edit')]   // 250回チェックした前に、1回直している
})
afterEach(() => { app?.unmount(); host?.remove() })

it('チェックの記録は初めは隠れ、切り替えると出る', async () => {
  await mount({ target: 'checklist' })
  expect(actions()).toEqual(['edit'])
  expect(H.calls).toHaveLength(1)
  host.querySelector('.cl-marks input').click(); await settle()
  expect(actions()).toHaveLength(30)
  expect(H.calls.at(-1)).toMatchObject({ before: 0, marks: true })
  host.querySelector('.cl-more').click(); await settle()
  expect(actions()).toHaveLength(60)
})
it('古いサーバーが全部返しても、編集にたどり着く', async () => {
  H.old = true
  await mount({ target: 'checklist' })
  expect(actions()).toEqual(['edit'])
  expect(H.calls.map(c => c.before)).toEqual([0, 801])
  expect(host.querySelector('.cl-more')).toBeNull()
})
it('業務の記録には切り替えを出さず、全部見せる', async () => {
  await mount({ target: 'task' })
  expect(host.querySelector('.cl-marks')).toBeNull()
  expect(actions()).toHaveLength(30)
})
