// 定期の記録のカレンダー: 日を押すとその日の中身（誰が・抜けた項目）を出し、その日の回を開ける
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, computed } from 'vue'

const H = vi.hoisted(() => ({ lists: [], runs: {} }))
vi.mock('../composables/useChecklists.js', () => ({
  checklists: computed(() => H.lists),
  checklistRuns: computed(() => H.runs),
}))
vi.mock('../composables/useEscapeKey.js', () => ({ useEscapeKey: () => {}, useLayerWhile: () => {} }))

let app = null, host = null
const tick = async () => { for (let i = 0; i < 4; i++) await nextTick(); await new Promise(r => setTimeout(r, 0)) }
const now = new Date()
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = ''; H.lists = []; H.runs = {} })

describe('1つのカレンダー', () => {
  it('日を押すと誰が・抜けを出し、その日の回を開く', async () => {
    const cl = { id: 'cl1', name: '掃除', repeat: 'daily', startDate: today, items: [{ id: 'a', text: '床' }, { id: 'b', text: '窓' }] }
    H.lists = [cl]
    H.runs = { [`cl1|${today}|`]: { marks: { a: { s: 'done', by: '田中', at: new Date().toISOString() } } } }
    const runs = []
    const { default: Page } = await import('./RoutineRecords.vue')
    host = document.createElement('div'); document.body.appendChild(host)
    app = createApp({ render: () => h(Page, { focus: cl, onOpenRun: x => runs.push(x) }) }); app.mount(host); await tick()
    const cell = [...document.querySelectorAll('.rtr-cal button.d')].find(b => b.getAttribute('aria-label').startsWith(`${now.getDate()}日 `))
    cell.click(); await tick()
    expect(document.querySelector('.rtr-who').textContent).toContain('田中')
    expect(document.querySelector('.rtr-miss').textContent).toContain('窓')
    document.querySelector('.rtr-open').click(); await tick()
    expect(runs).toEqual([{ cl, date: today, slot: '' }])
  })
})
