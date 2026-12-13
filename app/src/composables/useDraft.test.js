// 棚卸の下書き（composables/useDraft.js）。在庫と同期・履歴の口は差し替え、
// 何を端末に置き、どの形の下書きからどう戻すかを見る（古い形の下書きも）。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref, reactive, nextTick } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useInventory.js', () => ({
  useInventory: () => ({ inventory: m.inventory, itemNotes: m.notes, filledCount: m.filled, isCompleted: m.isCompleted }),
  applyRemoteUpdate: (...a) => m.applied.push(a),
  mergeNotes: (n) => m.merged.push(['notes', n]),
}))
vi.mock('./useSync.js', () => ({ mergeAuditLog: (a) => m.merged.push(['audit', a]) }))
vi.mock('./useHistory.js', () => ({ useHistory: () => ({ getSnapshotBySessionId: (id) => m.snaps[id] ?? null }) }))
const { useDraft } = await import('./useDraft.js')

let d, api
const KEY = 'inv_draft_s1'
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  Object.assign(m, {
    inventory: reactive({}), notes: reactive({}), filled: ref(0), isCompleted: ref(false), applied: [], merged: [], snaps: {},
  })
  d = {
    currentView: ref('session'), pendingSession: ref({ id: 's1' }),
    activeTimer: { activeMs: ref(5000), resume: vi.fn() }, auditLog: reactive([]), touchSession: vi.fn(),
  }
  api = useDraft(d)
})
afterEach(() => vi.useRealTimers())

describe('useDraft', () => {
  it('在庫・備考・稼働時間・変更履歴を下書きに置く。空なら置かない', () => {
    api._saveDraft('s1')
    expect(localStorage.getItem(KEY)).toBeNull()
    m.inventory.トマト = { qty: 3, unit: '個' }
    d.auditLog.push({ id: 'a1' })
    api._saveDraft('s1')
    expect(JSON.parse(localStorage.getItem(KEY))).toEqual({ inv: { トマト: { qty: 3, unit: '個' } }, notes: {}, activeMs: 5000, audit: [{ id: 'a1' }] })
  })

  it('下書きから戻す: 変更履歴・備考を先に、数はそのあとに', () => {
    localStorage.setItem(KEY, JSON.stringify({ inv: { トマト: { qty: 3, unit: '個', enteredBy: '佐藤', updatedAt: 9 } }, activeMs: 7000, audit: [{ id: 'a1' }], notes: { トマト: 'x' } }))
    api._restoreDraft('s1')
    expect(d.activeTimer.resume).toHaveBeenCalledWith(7000)
    expect(m.merged).toEqual([['audit', [{ id: 'a1' }]], ['notes', { トマト: 'x' }]])
    expect(m.applied).toEqual([['トマト', 3, '個', '佐藤', 9]])
  })

  it('古い形（フラットな在庫・audit 無し）の下書きでも戻す', () => {
    localStorage.setItem(KEY, JSON.stringify({ トマト: { qty: 2, unit: '' }, なす: { unit: '本' } }))
    api._restoreDraft('s1')
    expect(m.applied).toEqual([['トマト', 2, '', '', undefined]])
    expect(m.merged[0]).toEqual(['audit', undefined])
  })

  it('下書きが無ければ完了したときの姿へ戻す（誰がいつは参加者から引く）', () => {
    m.snaps.s1 = {
      activeMs: 9000, auditLog: [{ id: 'z' }], savedAt: 100,
      items: [{ item: 'トマト', qty: 4, unit: '個', note: '傷' }, { item: 'なす', qty: null }],
      participants: [{ name: '鈴木', items: [{ item: 'トマト', at: 50 }] }],
    }
    api._restoreDraft('s1')
    expect(d.activeTimer.resume).toHaveBeenCalledWith(9000)
    expect(m.applied).toEqual([['トマト', 4, '個', '鈴木', 50]])
    expect(m.merged).toContainEqual(['notes', { トマト: { text: '傷', by: '', at: 0 } }])
  })

  it('変更履歴だけ戻す・消す', () => {
    localStorage.setItem(KEY, JSON.stringify({ inv: {}, audit: [{ id: 'a1' }] }))
    api._restoreDraftAudit('s1')
    expect(m.merged).toEqual([['audit', [{ id: 'a1' }]]])
    api._clearDraft('s1')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('入れた品目の数が変わったら、サーバーへ知らせて 2 秒後に下書きを置く。棚卸の外・完了後はしない', async () => {
    m.inventory.トマト = { qty: 1, unit: '' }
    m.filled.value = 1
    await nextTick()
    expect(d.touchSession).toHaveBeenCalledWith(1)
    vi.advanceTimersByTime(2000)
    expect(localStorage.getItem(KEY)).not.toBeNull()
    d.currentView.value = 'sessions'
    m.filled.value = 2
    await nextTick()
    expect(d.touchSession).toHaveBeenCalledTimes(1)
  })
})
