// 定期の記録: 日ごとの1行（済み・今日はなし（理由）・まだのもの）と、押すとその日の回を開く
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, computed } from 'vue'

const H = vi.hoisted(() => ({ lists: [], runs: {} }))
vi.mock('../composables/useChecklists.js', () => ({
  checklists: computed(() => H.lists),
  checklistRuns: computed(() => H.runs),
  canEditChecklists: computed(() => false),
  canEditChecklist: () => false,
}))
vi.mock('../composables/useEscapeKey.js', () => ({ useEscapeKey: () => {}, useLayerWhile: () => {} }))

let app = null, host = null
const tick = async () => { for (let i = 0; i < 4; i++) await nextTick(); await new Promise(r => setTimeout(r, 0)) }
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const day = n => { const d = new Date(); d.setDate(d.getDate() - n); return key(d) }
async function mount(props) {
  const { default: Page } = await import('./ChecklistsPage.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(Page, props) }); app.mount(host); await tick()
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = ''; H.lists = []; H.runs = {} })

describe('記録', () => {
  it('済み・今日はなし（理由）・まだのものを出し、押すとその日の回を開く', async () => {
    const cl = { id: 'cl1', name: '掃除', repeat: 'daily', startDate: day(1), items: [{ id: 'a', text: '床' }, { id: 'b', text: '窓' }, { id: 'c', text: '棚' }] }
    const at = new Date().toISOString()
    H.lists = [cl]
    H.runs = { [`cl1|${day(1)}|`]: { marks: { a: { s: 'done', by: '田中', at }, b: { s: 'skip', by: '鈴木', at, reason: '雨' } } } }
    const runs = []
    await mount({ historyOf: cl, 'onOpenRun': x => runs.push(x) })
    const rec = [...document.querySelectorAll('.cp-rec')]
    const y = rec.find(r => r.textContent.includes('今日はなし'))
    expect(y.textContent).toContain('今日はなし：窓（雨）')
    expect(y.textContent).toContain('棚')
    y.click(); await tick()
    expect(runs).toHaveLength(1)
    expect(runs[0].cl.id).toBe('cl1')
    expect(runs[0].date).toBe(day(1))
    expect(runs[0].slot).toBe('')
  })
})
