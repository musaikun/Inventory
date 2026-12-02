// スタッフ画面（User決定 2026-10-15・モック docs/mocks/staff-page-v2.html）:
// 一覧とログイン中をひとつに、人を押すと権限（4つのまとまり）と作業時間・やったこと
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, nextTick } from 'vue'

const staffAction = vi.fn(async () => ({}))
let staffList = []
const createInvite = vi.fn(async (name) => ({ invite: { id: 'inv_1', name, role: 'arbeit', expiresAt: new Date(Date.now() + 600000).toISOString(), token: 't' } }))
vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:,' } }))
vi.mock('../composables/useAuth.js', async () => {
  const { ref } = await import('vue')
  return {
    listStaff: vi.fn(async () => ({ staff: staffList, invites: [] })),
    createStaffInvite: (...a) => createInvite(...a), revokeStaffInvite: vi.fn(),
    staffAction: (...a) => staffAction(...a),
    ROLE_LABELS: { owner: 'オーナー', admin: '管理者', shain: '社員', arbeit: 'アルバイト' },
    currentStaff: ref(null), ownerName: ref('無才'), updateOwnerName: vi.fn(),
    getPresence: vi.fn(async () => ({ people: [
      { id: 'owner', name: '無才', owner: true, online: true, minutes: 480, lastSeenAt: new Date().toISOString() },
      { id: 'st_a', name: '山田', online: false, minutes: 370, lastSeenAt: new Date(Date.now() - 2 * 3600_000).toISOString() },
    ], sessions: [] })),
    getStaffActivity: vi.fn(async () => ({ work: [{ startedAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(), minutes: 90 }],
      actions: [{ at: new Date().toISOString(), kind: 'stock', text: '棚卸を始めた' }, { at: new Date().toISOString(), kind: 'in', text: '入庫 2品目', sub: 'キャベツ ほか' }] })),
  }
})

let app = null, host = null
const tick = async () => { for (let i = 0; i < 8; i++) await nextTick(); await new Promise(r => setTimeout(r, 0)) }
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
beforeEach(() => {
  staffAction.mockClear()
  staffList = [
    { id: 'st_a', name: '山田', role: 'arbeit', status: 'active', groups: ['inventory', 'tasks'], approvedAt: '2026-10-07T00:00:00Z' },
    { id: 'st_b', name: '佐藤', role: 'arbeit', status: 'pending', groups: ['inventory', 'tasks'] },
  ]
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null })

describe('スタッフ画面', () => {
  it('一覧はオーナーとスタッフ、開いている人が上。承認待ちはその場で。押すと権限のスイッチとやったこと', async () => {
    const { default: StaffPage } = await import('./StaffPage.vue')
    host = document.createElement('div'); document.body.appendChild(host)
    app = createApp(StaffPage); app.mount(host); await tick()
    const names = [...host.querySelectorAll('.sp2-p .sp2-tx b')].map(b => b.textContent)
    expect(names[0]).toContain('無才')
    expect(names[1]).toContain('山田')
    expect(host.querySelector('.sp2-p').textContent).toContain('いま使用中')
    expect(host.textContent).toContain('在庫管理・タスク')
    expect(host.querySelector('.sp2-pend').textContent).toContain('佐藤さんから参加の申請')
    await click([...host.querySelectorAll('.sp2-pend button')].find(b => b.textContent === '承認'))
    expect(staffAction).toHaveBeenCalledWith('st_b', 'approve', undefined)

    await click([...host.querySelectorAll('.sp2-p')].find(p => p.textContent.includes('山田')))
    expect(host.querySelector('.sp2-title').textContent).toBe('山田')
    const sw = [...host.querySelectorAll('.sp2-perm')]
    // 肩書きの代わりに「スタッフの管理」（管理者・店に1人）のスイッチ（User 2026-12-02）
    expect(sw.map(p => p.querySelector('b').textContent)).toEqual(['在庫管理', 'タスク管理', 'データの更新', 'レポート・分析・証跡', 'スタッフの管理'])
    expect(sw.map(p => p.querySelector('.sp2-sw').getAttribute('aria-checked'))).toEqual(['true', 'true', 'false', 'false', 'false'])
    expect(host.querySelector('.sp2-title-sel')).toBeNull()
    await click(sw[2].querySelector('.sp2-sw'))
    expect(staffAction).toHaveBeenLastCalledWith('st_a', 'grants', { groups: ['inventory', 'tasks', 'data'] })
    expect(host.querySelector('.sp2-lock').textContent).toContain('管理者だけ')
    // 使った日は1日1行（開いた回は押すと出る）
    const day = host.querySelector('.sp2-day')
    expect(day.textContent).toContain('計1時間30分 ・ 1回')
    expect(host.querySelector('.sp2-runs')).toBeNull()
    await click(day)
    expect(host.querySelectorAll('.sp2-run')).toHaveLength(1)
    await click([...host.querySelectorAll('.sp2-tabs button')].find(b => b.textContent === 'やったこと'))
    expect(host.textContent).toContain('棚卸を始めた')
    expect(host.textContent).toContain('キャベツ ほか')

    // オーナーの画面ではスイッチは全部オンで変えられない
    await click(host.querySelector('.sp2-back'))
    await click([...host.querySelectorAll('.sp2-p')].find(p => p.textContent.includes('無才')))
    expect([...host.querySelectorAll('.sp2-sw')].every(b => b.disabled && b.getAttribute('aria-checked') === 'true')).toBe(true)
  })

  it('ロック解除は止まっているときだけ。ログインを止めるときは一言確かめる', async () => {
    staffList[0].lockedUntil = new Date(Date.now() + 12 * 60_000).toISOString()
    const { default: StaffPage } = await import('./StaffPage.vue')
    host = document.createElement('div'); document.body.appendChild(host)
    app = createApp(StaffPage); app.mount(host); await tick()
    expect(host.querySelector('.sp2-p .sp2-stop').textContent).toBe('ロック中')
    await click([...host.querySelectorAll('.sp2-p')].find(p => p.textContent.includes('山田')))
    expect(host.querySelector('.sp2-lockwarn').textContent).toContain('あと12分')
    staffList = staffList.map(s => ({ ...s, lockedUntil: null }))   // 解除のあと読み直すと止まりは消えている
    await click(host.querySelector('.sp2-lockwarn button'))
    expect(staffAction).toHaveBeenLastCalledWith('st_a', 'unlock', undefined)
    expect(host.querySelector('.sp2-lockwarn')).toBeNull()

    await click([...host.querySelectorAll('.sp2-foot button')].find(b => b.textContent === 'ログインを止める'))
    expect(staffAction).not.toHaveBeenCalledWith('st_a', 'stop', undefined)
    expect(host.textContent).toContain('記録と権限は残り')
    await click([...host.querySelectorAll('.sp2-btn')].find(b => b.textContent === '止める'))
    expect(staffAction).toHaveBeenLastCalledWith('st_a', 'stop', undefined)
  })
})

describe('招待（肩書きをやめ、権限を選ぶ・User 2026-12-02）', () => {
  it('できることのスイッチを選んで招待を出す。肩書きは出さない', async () => {
    createInvite.mockClear()
    const { default: StaffPage } = await import('./StaffPage.vue')
    host = document.createElement('div'); document.body.appendChild(host)
    app = createApp(StaffPage); app.mount(host); await tick()
    await click([...host.querySelectorAll('button')].find(b => b.textContent.includes('スタッフを招待する')))
    expect(host.textContent).not.toContain('肩書き')
    const name = host.querySelector('#inv-name'); name.value = '田中'; name.dispatchEvent(new Event('input')); await tick()
    const sw = [...host.querySelectorAll('.sp2-perm')]
    expect(sw.map(p => p.querySelector('b').textContent)).toEqual(['在庫管理', 'タスク管理', 'データの更新', 'レポート・分析・証跡', 'スタッフの管理'])
    await click(sw[0].querySelector('.sp2-sw'))   // 在庫管理を外す
    await click(sw[3].querySelector('.sp2-sw'))   // レポートを足す
    await click([...host.querySelectorAll('button')].find(b => b.textContent.trim() === '招待を出す'))
    expect(createInvite).toHaveBeenCalledWith('田中', { groups: ['tasks', 'report'], admin: false })
  })
})
