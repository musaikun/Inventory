// 棚卸の画面の注意書き（components/SessionNotices.vue）。同期と在庫の口は差し替え、
// 出る条件・押したときに App へ返す知らせ・複数人が入力した品目のまとめ方を見る。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, reactive, ref } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('../composables/useSync.js', async () => {
  const { computed, reactive } = await import('vue')
  m.sync = reactive({ active: false, host: false })
  m.auditLog = reactive([])
  m.requests = reactive([])
  return {
    useSync: () => ({ isActive: computed(() => m.sync.active), isHost: computed(() => m.sync.host), auditLog: m.auditLog }),
    pendingItemRequests: m.requests,
  }
})
vi.mock('../composables/useInventory.js', async () => {
  const { reactive } = await import('vue')
  m.inventory = reactive({}); m.flags = reactive({})
  return { useInventory: () => ({ inventory: m.inventory, recountFlags: m.flags }) }
})
const st = await import('../composables/sessionScreenState.js')
const { default: SessionNotices } = await import('./SessionNotices.vue')

let app, host, ev, props
async function mount(extra = {}) {
  ev = []
  props = reactive({ inputLocked: false, approvedAddItem: null, recountOpen: false, conflictOpen: false, ...extra })
  const on = (name) => (...a) => ev.push([name, ...a])
  host = document.createElement('div')
  app = createApp({
    render: () => h(SessionNotices, {
      ...props,
      'onUpdate:approvedAddItem': v => { props.approvedAddItem = v },
      'onUpdate:recountOpen': v => { props.recountOpen = v },
      'onUpdate:conflictOpen': v => { props.conflictOpen = v },
      onResolveConflict: on('resolve'), onApprove: on('approve'), onReject: on('reject'),
      onApprovedQty: on('approvedQty'), onTap: on('tap'), onToggleRecount: on('toggle'),
    }),
  })
  app.mount(host)
  await nextTick()
}
const btn = (t) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(t))

beforeEach(() => {
  st.resetSessionScreenState()
  Object.assign(m.sync, { active: false, host: false })
  m.auditLog.splice(0); m.requests.splice(0)
  for (const k of Object.keys(m.inventory)) delete m.inventory[k]
  for (const k of Object.keys(m.flags)) delete m.flags[k]
})
afterEach(() => app?.unmount())

describe('SessionNotices', () => {
  it('何も無ければ何も出さない', async () => {
    await mount()
    expect(host.textContent.trim()).toBe('')
  })

  it('同時入力の競合: 合計・自分・相手を App へ返す', async () => {
    st.conflictQueue.value.push({ ingredient: 'トマト', local: { qty: 2, unit: '個' }, remoteBy: '花子', remoteQty: 3, remoteUnit: '個' })
    await mount()
    expect(btn('合計').textContent).toContain('5個')
    btn('合計').click(); btn('自分').click(); btn('相手').click()
    expect(ev.map(e => e[2])).toEqual(['sum', 'mine', 'theirs'])
  })

  it('追加の申請はまとめ役にだけ出し、承認・拒否を返す', async () => {
    m.requests.push({ requestId: 'r1', fromDeviceName: '花子', name: 'なす' })
    await mount()
    expect(btn('承認')).toBeUndefined()
    m.sync.host = true
    await nextTick()
    btn('承認').click(); btn('拒否').click()
    expect(ev.map(e => [e[0], e[1].requestId])).toEqual([['approve', 'r1'], ['reject', 'r1']])
  })

  it('承認された知らせ: 数量へ進む・閉じる', async () => {
    await mount({ approvedAddItem: 'なす' })
    btn('数量を入れる').click()
    expect(ev).toEqual([['approvedQty']])
    host.querySelector('[aria-label="閉じる"]').click()
    expect(props.approvedAddItem).toBe(null)
  })

  it('申請中はゲストが取り消せる', async () => {
    st.pendingGuestRequest.value = { name: 'なす' }
    await mount()
    btn('取消').click()
    expect(st.pendingGuestRequest.value).toBe(null)
  })

  it('あとで数える: 開くと数と解除が出る。入力を止めていると解除は出さない', async () => {
    m.flags.トマト = true
    m.inventory.トマト = { qty: 3, unit: '個' }
    await mount()
    btn('あとで数える品目が 1件').click()
    expect(props.recountOpen).toBe(true)
    await nextTick()
    expect(host.querySelector('.recount-notice-qty').textContent).toBe('3個')
    btn('解除').click()
    expect(ev).toEqual([['toggle', 'トマト', false]])
    props.inputLocked = true
    await nextTick()
    expect(btn('解除')).toBeUndefined()
  })

  it('複数人が入力した品目: 同期中に2人以上が数を入れた品目だけ。フラグ操作は数えない', async () => {
    m.sync.active = true
    m.auditLog.push(
      { ingredient: 'トマト', enteredBy: 'A', totalQty: 1, unit: '個' },
      { ingredient: 'トマト', enteredBy: 'B', totalQty: 4, unit: '個' },
      { ingredient: 'なす', enteredBy: 'A', totalQty: 1, unit: '本' },
      { ingredient: 'なす', enteredBy: 'B', action: 'flag_recount' },
    )
    await mount({ conflictOpen: true })
    const items = host.querySelectorAll('.conflict-notice-item')
    expect(items.length).toBe(1)
    expect(items[0].textContent).toContain('A・B / 現在 4個')
    items[0].click()
    expect(ev).toEqual([['tap', 'トマト']])
  })
})
