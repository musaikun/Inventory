// 棚卸・発注中の品目の登録（composables/useSessionItemForm.js）。同期の口は差し替え、
// 登録の後は検索欄を空にして数量へ進むこと・申請はまとめ役へ送ること・候補から新規登録へ渡すことを見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { reactive, ref, nextTick } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useConfig.js', () => ({ useConfig: () => ({ config: m.config }) }))
vi.mock('./useSync.js', async () => {
  const { computed } = await import('vue')
  return {
    useSync: () => ({ isActive: computed(() => m.active), isHost: computed(() => m.host) }),
    broadcastConfig: (p) => m.calls.push(['config', p]),
    broadcastItemAddRequest: (...a) => m.calls.push(['request', ...a]),
  }
})
vi.mock('../utils/analytics.js', () => ({ track: () => {} }))
const st = await import('./sessionScreenState.js')
const { useSessionItemForm } = await import('./useSessionItemForm.js')

let d, api
beforeEach(() => {
  st.resetSessionScreenState()
  Object.assign(m, { config: reactive({ units: { なす: '本' } }), active: false, host: false, calls: [] })
  d = {
    searchInputRef: ref({ focus: vi.fn() }), showToast: vi.fn(), _configPayload: () => 'P', _walkRegister: vi.fn(), _restartIfContinuous: vi.fn(),
    openConfirm: vi.fn(), onUnhideItem: vi.fn(),
  }
  api = useSessionItemForm(d)
  st.searchText.value = 'なす'
})

describe('useSessionItemForm', () => {
  it('足したら検索欄を空にして数量へ。まとめ役なら品目リストを配る', () => {
    m.active = true; m.host = true
    st.itemForm.value = { name: 'なす', qty: 2 }
    api.onSessionItemAdded('なす')
    expect(st.itemForm.value).toBe(null)
    expect(st.searchText.value).toBe('')
    expect(m.calls).toEqual([['config', 'P']])
    expect(d.openConfirm).toHaveBeenCalledWith('なす', 2, '本', 'search')
  })

  it('隠していた品目は戻してから数量へ', () => {
    st.itemForm.value = { name: 'なす', unit: '袋' }
    api.onSessionItemUnhide('なす')
    expect(d.onUnhideItem).toHaveBeenCalledWith('なす')
    expect(d.openConfirm).toHaveBeenCalledWith('なす', null, '袋', 'search')
  })

  it('ゲストの申請はまとめ役へ送り、承認待ちにして検索欄へ戻る', async () => {
    st.itemForm.value = { name: 'しそ', request: true }
    api.onSessionItemRequest({ name: 'しそ', unit: '' })
    expect(st.pendingGuestRequest.value.name).toBe('しそ')
    expect(m.calls[0].slice(0, 3)).toEqual(['request', 'しそ', ''])
    await nextTick()
    expect(d.searchInputRef.value.focus).toHaveBeenCalled()
  })

  it('閉じたら連続の声を戻す', () => {
    st.itemForm.value = { name: 'なす' }
    api.onSessionItemFormClose()
    expect(st.itemForm.value).toBe(null)
    expect(d._restartIfContinuous).toHaveBeenCalled()
  })

  it('候補から新規登録: 候補を閉じて登録の流れへ渡す', () => {
    st.candidateState.value = { searchTerm: 'みょうが', qty: 1, unit: '個' }
    api.onCandidateCreate()
    expect(st.candidateState.value).toBe(null)
    expect(d._walkRegister).toHaveBeenCalledWith('みょうが', 1, '個')
  })
})
