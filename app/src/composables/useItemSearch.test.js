// 品目を探す（composables/useItemSearch.js）: 打った文字から、数量の確認・候補・その場の登録のどれへ進むか。
// 声の入力は useVoice を差し替えて、ボタンの出入りと連続入力の再開だけを見る。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref, reactive, effectScope } from 'vue'

const voice = vi.hoisted(() => ({ listening: null, onResult: null, start: vi.fn(), stop: vi.fn() }))
vi.mock('./useVoice.js', async (orig) => {
  const real = await orig()
  const { ref } = await import('vue')
  return {
    ...real,
    useVoice: (onResult) => { voice.onResult = onResult; voice.listening = ref(false); return { isListening: voice.listening, liveText: ref(''), start: voice.start, stop: voice.stop } },
  }
})
vi.mock('../utils/analytics.js', () => ({ track: vi.fn() }))
const plan = vi.hoisted(() => ({ canAdd: true }))
vi.mock('../utils/planLimits.js', () => ({ canAddItem: () => plan.canAdd, FREE_ITEM_LIMIT: 30 }))
const { useItemSearch } = await import('./useItemSearch.js')

let scope, d, api
function setup({ order = ['トマト', 'トマトケチャップ'], codes = {}, guest = false } = {}) {
  d = {
    config: reactive({ order, codes, units: { トマト: '個' }, categories: {} }),
    dictionary: ref({}), masterDict: {},
    candidateState: ref(null), searchText: ref(''), searchStatus: ref(''), searchInputRef: ref({ blur: vi.fn(), focus: vi.fn() }),
    syncActive: ref(guest), syncIsHost: ref(!guest), pendingGuestRequest: ref(null),
    openConfirm: vi.fn(), openUpgrade: vi.fn(), showToast: vi.fn(), openItemForm: vi.fn(),
  }
  scope = effectScope()
  api = scope.run(() => useItemSearch(d))
}
const type = (t) => { d.searchText.value = t; api.onTextSearch() }

beforeEach(() => { vi.useFakeTimers(); plan.canAdd = true; voice.start.mockClear(); voice.stop.mockClear() })
afterEach(() => { scope?.stop(); vi.useRealTimers() })

describe('useItemSearch: 文字で探す', () => {
  it('商品コードに一致すれば、その品目の数量の確認へ', () => {
    setup({ codes: { トマト: 'A001' } })
    type('A001')
    expect(d.openConfirm).toHaveBeenCalledWith('トマト', null, '個', 'search')
  })

  it('声で言った文字全体が品目名なら、数量に分けずにその品目へ', () => {
    setup({ order: ['コーラ500ml'] })
    voice.onResult('コーラ500ml')
    expect(d.searchText.value).toBe('コーラ500ml')
    expect(d.openConfirm).toHaveBeenCalledWith('コーラ500ml', null, '', 'search')
  })

  it('候補があれば候補を出す（数量も持って行く）', () => {
    setup()
    type('トマ 3')
    expect(d.candidateState.value).toMatchObject({ searchTerm: 'トマ', qty: 3 })
    expect(d.searchInputRef.value.blur).toHaveBeenCalled()
  })

  it('候補が無ければ、その場の登録へ（言った数量・単位を引き継ぐ）', () => {
    setup()
    type('なす 2本')
    expect(d.openItemForm).toHaveBeenCalledWith({ name: 'なす', qty: 2, unit: '本', request: false })
  })

  it('ゲストは登録が申請になる。前の申請が承認待ちなら止める', () => {
    setup({ guest: true })
    type('なす')
    expect(d.openItemForm).toHaveBeenCalledWith(expect.objectContaining({ name: 'なす', request: true }))
    d.openItemForm.mockClear()
    d.pendingGuestRequest.value = { requestId: 'r', name: 'きゅうり' }
    type('なす')
    expect(d.openItemForm).not.toHaveBeenCalled()
    expect(d.showToast).toHaveBeenCalled()
  })

  it('品目の上限なら登録へ進まずに上限の案内', () => {
    plan.canAdd = false
    setup()
    type('なす')
    expect(d.openUpgrade).toHaveBeenCalled()
    expect(d.openItemForm).not.toHaveBeenCalled()
  })

  it('空なら何もしない。検索欄に入ると「話してください…」を消し、声を止める', () => {
    setup()
    type('   ')
    expect(d.openConfirm).not.toHaveBeenCalled()
    d.searchText.value = '話してください…'
    voice.listening.value = true
    api.onSearchFocus()
    expect(d.searchText.value).toBe('')
    expect(voice.stop).toHaveBeenCalled()
  })
})

describe('useItemSearch: 声', () => {
  it('ボタンは止まっていれば始め、聞いていれば止める', () => {
    setup()
    api.onVoiceButtonTap()
    expect(voice.start).toHaveBeenCalledTimes(1)
    voice.listening.value = true
    api.onVoiceButtonTap()
    expect(voice.stop).toHaveBeenCalledTimes(1)
  })

  it('連続入力の間は、確定の後に 0.4 秒で次を聞く。止めたら聞かない', () => {
    setup()
    api.continuousMode.value = true
    api._restartIfContinuous()
    vi.advanceTimersByTime(400)
    expect(voice.start).toHaveBeenCalledTimes(1)
    api.onForceStop()
    api._restartIfContinuous()
    vi.advanceTimersByTime(400)
    expect(voice.start).toHaveBeenCalledTimes(1)
    expect(api.continuousMode.value).toBe(false)
  })
})
