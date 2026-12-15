// 画面の行き来（composables/useAppNavigate.js）。独立ページは戻り先を覚え、完了の結果が決まるまで品目・在庫の画面へは入らないこと、
// サイドナビは棚卸を離れるときにホームへ戻る確認を通すこと、閉じてはいけないモーダルの間は動かないことを見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useSession.js', async () => { const { ref } = await import('vue'); m.pending = ref(null); return { useSession: () => ({ pendingSession: m.pending }) } })
vi.mock('./appMenuState.js', () => ({ isBackBlocked: () => m.blocked }))
const { useAppNavigate } = await import('./useAppNavigate.js')

let d, api
beforeEach(() => {
  m.blocked = false
  m.pending.value = null
  d = {
    currentView: ref('sessions'), homeTab: ref('dash'), settingsOpen: ref(false),
    _loadOrderData: vi.fn(), _pullMovements: vi.fn(), openJournalDay: vi.fn(),
    _blockedByCompletion: vi.fn(() => false), onGoHome: vi.fn(async () => { d.currentView.value = 'sessions' }), onSessionResume: vi.fn(async () => {}),
  }
  api = useAppNavigate(d)
})

describe('useAppNavigate', () => {
  it('履歴は完了の結果が決まらなくても開ける。棚卸中から開いて戻るとホームへ（数えかけに割り込まない）', () => {
    d._blockedByCompletion.mockReturnValue(true)
    d.currentView.value = 'session'
    api.openPage('history')
    expect(d.currentView.value).toBe('history')
    expect(d._loadOrderData).toHaveBeenCalled()
    api.onPageBack()
    expect(d.currentView.value).toBe('sessions')
  })

  it('品目・在庫の画面は完了の結果が決まるまで開かない', () => {
    d._blockedByCompletion.mockReturnValue(true)
    api.openPage('movements')
    expect(d.currentView.value).toBe('sessions')
  })

  it('データ管理はホームの設定を開く', () => {
    api.openPage('master')
    expect(d.settingsOpen.value).toBe(true)
    expect(d.homeTab.value).toBe('home')
  })

  it('履歴で日を押すと日誌のその日へ', () => {
    d.currentView.value = 'history'
    api.onHistoryPickDay('2026-12-01')
    expect(d.openJournalDay).toHaveBeenCalledWith('2026-12-01')
    expect(d.homeTab.value).toBe('calendar')
    expect(d.currentView.value).toBe('sessions')
  })

  it('サイドナビ: 棚卸からはホームへ戻る確認を通し、断られたら動かない', async () => {
    d.currentView.value = 'session'
    d.onGoHome.mockImplementation(async () => {})
    await api.onDesktopNavigate('history')
    expect(d.currentView.value).toBe('session')
    d.onGoHome.mockImplementation(async () => { d.currentView.value = 'sessions' })
    await api.onDesktopNavigate('history')
    expect(d.currentView.value).toBe('history')
  })

  it('サイドナビ: 棚卸へは進行中を再開する。閉じてはいけないモーダルの間は動かない', async () => {
    m.pending.value = { id: 's1' }
    await api.onDesktopNavigate('session')
    expect(d.onSessionResume).toHaveBeenCalledWith({ id: 's1' })
    m.blocked = true
    await api.onDesktopNavigate('history')
    api.onPageBack()
    expect(d.currentView.value).toBe('sessions')
  })
})
