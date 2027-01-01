// やることの知らせ（新着）と、参加申請のやること（User決定 2026-10-04・2026-10-14）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useStore.js', async (orig) => ({ ...(await orig()), saveTaskToD1: vi.fn(async () => true), loadTasksFromD1: vi.fn(async () => []) }))

let app = null, host = null
const tick = async () => { for (let i = 0; i < 4; i++) await nextTick() }
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
async function mount(comp, props = {}) {
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(comp, props) }); app.mount(host); await tick()
}
beforeEach(() => { localStorage.clear(); vi.resetModules(); localStorage.setItem('_device_name', '高木') })
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null })

describe('知らせとバッジ', () => {
  it('他の端末が追加したら「新着」になり（ホームのメニューの業務に出す）、知らせを確認すると消える', async () => {
    const T = await import('../composables/useTasks.js')
    T.applyRemoteTasks([])   // 初めて読んだ（ここまでを確認済みにする）
    const later = new Date(Date.now() + 1000).toISOString()
    T.applyRemoteTasks([{ id: 'n1', date: '2026-10-06', text: '製氷機のフィルター交換', createdBy: '山田', createdById: 'other', createdAt: later, updatedAt: later }])
    // 下のタブはやめた（2026-11-28）。「新着」はホームのメニューの「業務」に出す（HomeTop の workBadge・SessionListPage.home.test.js）
    expect(T.newTasks.value.map(t => t.id)).toEqual(['n1'])
    const { default: News } = await import('./TaskNews.vue')
    await mount(News)
    expect(host.textContent).toContain('山田さんがやることを1件追加しました')
    expect(host.textContent).toContain('10/6 製氷機のフィルター交換')
    vi.useFakeTimers(); vi.setSystemTime(new Date(Date.now() + 5000))
    await click(host.querySelector('.tn-ok'))
    vi.useRealTimers()
    expect(host.querySelector('.tn')).toBeNull()
  })

})

describe('参加申請のやること（User決定 2026-10-14）', () => {
  it('手では完了にできない（承認・お断りで自動で完了）', async () => {
    const T = await import('../composables/useTasks.js')
    T.applyRemoteTasks([{ id: 't_join_st_1', date: '2026-10-14', text: '山田さんから参加の申請がありました。承認するか決めてください', kind: 'staff_join', refId: 'st_1',
      assign: 'person', assigneeId: 'owner', assigneeName: '店長', createdBy: 'pantops', createdById: 'system', createdAt: '2026-10-14T00:00:00Z', updatedAt: '1' }])
    expect(T.toggleTask(T.tasksOn('2026-10-14')[0].id)).toBeNull()
  })
})
