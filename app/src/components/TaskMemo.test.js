// やることのメモを詳細で全文見る・直す（User 2026-11-30）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useStore.js', async (orig) => ({
  ...(await orig()), loadTaskNotesFromD1: vi.fn(async () => ({ notes: [] })), saveTaskToD1: vi.fn(async () => true),
}))

let app = null
const tick = async () => { for (let i = 0; i < 6; i++) await nextTick() }
const $ = s => document.body.querySelector(s)
const btn = label => [...document.body.querySelectorAll('button')].find(b => b.textContent.trim() === label)
async function mount(comp, props) {
  const host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(comp, props) }); app.mount(host); await tick()
}
beforeEach(() => { localStorage.clear(); vi.resetModules(); localStorage.setItem('_device_name', '高木') })
afterEach(() => { app?.unmount(); app = null; document.body.innerHTML = '' })

const LONG = '1行目: 業者さんは 090-0000-0000\n2行目: 見積もりは明後日\n' + 'くわしく。'.repeat(40)

describe('TaskMemo', () => {
  it('進行中のシートにメモの全文が改行どおりに出る。編集で直して保存できる', async () => {
    const T = await import('../composables/useTasks.js')
    const t = T.addTask('2026-11-30', '冷蔵庫の修理', null, null, { progress: 'doing', note: LONG })
    const { default: Sheet } = await import('./ProgressSheet.vue')
    await mount(Sheet, { task: T.aliveTasks.value.find(x => x.id === t.id) })
    expect($('.tm-body').textContent).toBe(LONG.trim())
    btn('編集').click(); await tick()
    const ta = $('.tm-in')
    expect(ta.value).toBe(LONG.trim())
    ta.value = '部品は来週'; ta.dispatchEvent(new Event('input')); await tick()
    btn('保存').click(); await tick()
    expect(T.aliveTasks.value.find(x => x.id === t.id).note).toBe('部品は来週')
    expect($('.tm-body').textContent).toBe('部品は来週')
  })
  it('メモが無ければ「＋ 書く」。済んだものは見るだけ', async () => {
    const T = await import('../composables/useTasks.js')
    const a = T.addTask('2026-11-30', '野菜の検品')
    const { default: Memo } = await import('./TaskMemo.vue')
    await mount(Memo, { task: T.aliveTasks.value.find(x => x.id === a.id) })
    expect(btn('＋ 書く')).toBeTruthy()
    app.unmount(); document.body.innerHTML = ''
    const b = T.addTask('2026-11-30', '発注', null, null, { note: '済んだメモ' })
    T.toggleTask(b.id)
    await mount(Memo, { task: T.aliveTasks.value.find(x => x.id === b.id) })
    expect($('.tm-body').textContent).toBe('済んだメモ')
    expect(btn('編集')).toBeUndefined()
  })
})
