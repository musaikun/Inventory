// ホームで棚卸を消す（composables/useSessionDelete.js）。セッション・在庫・履歴の口は差し替え、
// 完了の結果待ちは消させないこと・開いていた棚卸なら手元の数も捨てること・履歴の控えは ID で消すことを見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { reactive, ref } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useSession.js', () => ({ useSession: () => ({ pendingSession: m.pending, clear: () => m.calls.push('clearSession') }) }))
vi.mock('./useInventory.js', () => ({ useInventory: () => ({ inventory: m.inventory, isCompleted: m.completed, reset: () => m.calls.push('reset') }) }))
vi.mock('./useHistory.js', () => ({
  useHistory: () => ({ getSnapshotBySessionId: (id) => m.snaps[id] ?? null, deleteSnapshotLocal: (id) => m.calls.push(['delLocal', id]) }),
}))
vi.mock('./useSync.js', () => ({ clearAuditLog: () => m.calls.push('clearAudit') }))
vi.mock('./useStore.js', () => ({ deleteSnapshotFromD1: async (id) => { m.calls.push(['delD1', id]) } }))
const { useSessionDelete } = await import('./useSessionDelete.js')

let d, api
beforeEach(() => {
  Object.assign(m, { pending: ref(null), inventory: reactive({}), completed: ref(false), snaps: {}, calls: [] })
  d = { _clearDraft: (id) => m.calls.push(['draft', id]), _blockedByCompletion: vi.fn(() => false) }
  api = useSessionDelete(d)
})

describe('useSessionDelete', () => {
  it('開いていた棚卸を消すと、セッションと手元の数も捨て、履歴の控えを ID で消す', () => {
    m.pending.value = { id: 's1' }
    m.snaps.s1 = {}
    api.onDeleteSession('s1')
    expect(m.calls).toEqual([['draft', 's1'], 'clearSession', 'reset', 'clearAudit', ['delLocal', 's1'], ['delD1', 's1']])
  })

  it('完了の結果待ちの棚卸は消させない', () => {
    m.pending.value = { id: 's1' }
    d._blockedByCompletion.mockReturnValue(true)
    api.onDeleteSession('s1')
    expect(m.calls).toEqual([])
  })

  it('ホームで別の棚卸を消すと手元の途中の数も捨てる。完了済みなら残す', () => {
    api.onDeleteSession('s2')
    expect(m.calls).toEqual([['draft', 's2'], 'reset', 'clearAudit'])
    m.calls = []; m.completed.value = true
    api.onDeleteSession('s2')
    expect(m.calls).toEqual([['draft', 's2']])
  })

  it('続きの無い途中の数は捨てる。開いている・完了済み・空なら何もしない', () => {
    api.onNoOpenStock()
    expect(m.calls).toEqual([])
    m.inventory.トマト = { qty: 1 }
    api.onNoOpenStock()
    expect(m.calls).toEqual(['reset', 'clearAudit'])
    m.calls = []; m.pending.value = { id: 's1' }
    api.onNoOpenStock()
    expect(m.calls).toEqual([])
  })
})
