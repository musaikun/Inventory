// 在庫の記録と同期の受け口（composables/useInventorySync.js）。
// 在庫・同期・記録の口は差し替え、記録をどこへ残し、届いた在庫をいつ受けるかを見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, reactive } from 'vue'

const m = vi.hoisted(() => ({ cb: {} }))
vi.mock('./useInventory.js', () => ({
  useInventory: () => ({ inventory: m.inventory, recountFlags: m.flags, itemNotes: {}, isCompleted: m.isCompleted, setRecountFlag: m.setRecountFlag, reset: m.reset }),
  applyRemoteUpdate: (...a) => m.got.push(['update', ...a]),
  applyRemoteRemove: (...a) => m.got.push(['remove', ...a]),
  applyRemoteRecountFlag: () => {},
  applyNote: (...a) => { m.got.push(['note', ...a]); return true },
  mergeNotes: (...a) => m.got.push(['notes', ...a]),
}))
vi.mock('./useConfig.js', () => ({ useConfig: () => ({ config: { isCustom: true }, serializeConfigData: () => ({ order: [] }) }) }))
vi.mock('./useSync.js', () => {
  const on = (k) => (...f) => { m.cb[k] = f.length > 1 ? f : f[0] }
  return {
    setInventoryCallbacks: on('inv'), registerInventoryGetter: on('invGet'), setRecountFlagCallback: on('flag'),
    registerRecountFlagsGetter: on('flagGet'), registerConfigGetter: on('cfgGet'), registerNotesGetter: on('notesGet'),
    setNoteCallbacks: on('notes'), setAuditEntryCallback: on('audit'), setClearInventoryCallback: on('clear'),
    myRecordId: () => 'me1',
    broadcastNote: (...a) => m.sent.push(['note', ...a]),
    broadcastRecountFlag: (...a) => m.sent.push(['flag', ...a]),
    addLocalAuditEntry: (e) => m.local.push(e),
  }
})
vi.mock('./useAuditSync.js', () => ({ queueAuditEntries: (...a) => m.queued.push(a) }))
vi.mock('./useAuth.js', async () => { const { ref } = await import('vue'); return { isAuthenticated: ref(true) } })
vi.mock('./useDeviceId.js', async () => { const { ref } = await import('vue'); return { deviceName: ref('厨房') } })
const st = await import('./sessionScreenState.js')
const { isAuthenticated } = await import('./useAuth.js')
const { useInventorySync } = await import('./useInventorySync.js')

let d, api
function setup({ sync = false, host = true, roomType = 'stock', session = 's1' } = {}) {
  st.resetSessionScreenState()
  isAuthenticated.value = true
  Object.assign(m, {
    inventory: reactive({ トマト: { qty: 3, unit: '個' } }), flags: reactive({}), isCompleted: ref(false),
    got: [], sent: [], local: [], queued: [], setRecountFlag: vi.fn(), reset: vi.fn(),
  })
  d = {
    syncActive: ref(sync), syncIsHost: ref(host), syncState: reactive({ roomType }), pendingSession: ref(session ? { id: session } : null),
    showToast: vi.fn(), markActivity: vi.fn(),
  }
  api = useInventorySync(d)
}
beforeEach(() => setup())

describe('useInventorySync: 記録', () => {
  it('ひとりの入力は手元の履歴に足し、セッションの記録として D1 へ送る', () => {
    api._localAudit('トマト', 'overwrite', 3, 3, '個')
    expect(m.local[0]).toMatchObject({ ingredient: 'トマト', action: 'overwrite', enteredBy: '厨房', enteredById: 'me1' })
    expect(m.queued).toEqual([['s1', m.local[0]]])
  })

  it('ゲスト・ログインしていない・セッションの無い入力は D1 へ送らない', () => {
    setup({ sync: true, host: false }); m.cb.audit({ id: 'a' })
    setup({ session: null }); m.cb.audit({ id: 'b' })
    setup(); isAuthenticated.value = false; m.cb.audit({ id: 'c' })
    expect(m.queued).toEqual([])
  })

  it('あとで数える: ひとりなら記録を付け、同期中は配信する。完了後は変えない', () => {
    api.onToggleRecountFlag('トマト', true)
    expect(m.local[0]).toMatchObject({ action: 'flag_recount', totalQty: 3 })
    setup({ sync: true })
    api.onToggleRecountFlag('トマト', false)
    expect(m.sent).toEqual([['flag', 'トマト', false]])
    m.isCompleted.value = true
    api.onToggleRecountFlag('トマト', true)
    expect(m.setRecountFlag).toHaveBeenCalledTimes(1)
  })
})

describe('useInventorySync: 受け口', () => {
  it('同じ種類のルームの在庫と備考だけ受ける', () => {
    setup({ roomType: 'order' })
    m.cb.inv[0]('トマト', 1, '個')
    m.cb.notes[1]({ トマト: 'x' })
    expect(m.got).toEqual([])
    st.sessionMode.value = 'order'
    m.cb.inv[0]('トマト', 1, '個')
    m.cb.inv[1]('なす', 1000)
    expect(m.got).toEqual([['update', 'トマト', 1, '個'], ['remove', 'なす', 1000]])
  })

  it('備考を書いたらルームに入っていれば配る', () => {
    setup({ sync: true })
    api.onItemNote('トマト', '傷あり')
    expect(m.sent).toEqual([['note', 'トマト', '傷あり']])
  })

  it('送る中身を渡し、ルームから消せと言われたら在庫を消す', () => {
    expect(m.cb.invGet()).toEqual({ トマト: { qty: 3, unit: '個' } })
    expect(m.cb.cfgGet()).toEqual({ order: [], isCustom: true })
    m.cb.clear()
    expect(m.reset).toHaveBeenCalled()
  })
})
