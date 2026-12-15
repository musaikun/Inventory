// 入口・ログインの後（composables/useEntryFlow.js）。認証と再送の口は差し替え、
// ランディングからの行き先・ログインの後は送り切ってから読むこと・スタッフの参加・アカウント削除の後を見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useAuth.js', async () => {
  const { ref } = await import('vue')
  return { isAuthenticated: m.auth = ref(false), refreshMe: () => m.calls.push('refreshMe'), currentStaff: m.staff = ref(null) }
})
vi.mock('./useStore.js', () => ({ clearAuthBlock: () => m.calls.push('drain') }))
vi.mock('../services/authResume.js', () => ({
  resumeAfterLogin: async ({ drain, pull, onPendingLeft }) => { drain(); if (m.left) onPendingLeft(m.left); else pull() },
}))
const menu = await import('./appMenuState.js')
const { useEntryFlow } = await import('./useEntryFlow.js')

let d, api
beforeEach(() => {
  m.calls = []; m.left = 0; m.auth.value = false; m.staff.value = null
  d = { currentView: ref('landing'), showToast: vi.fn(), _askNameAndJoin: vi.fn(), _startSessionView: vi.fn(async () => {}), _pullAccountConfig: () => m.calls.push('pull') }
  api = useEntryFlow(d)
})

describe('useEntryFlow', () => {
  it('ランディング: ゲストは名前を訊いて入る・ホストはログインの有無で分ける・それ以外は棚卸を始める', async () => {
    await api.onLandingStarted({ joinRoom: 'R1', joinSessionId: 's1' })
    expect(d._askNameAndJoin).toHaveBeenCalledWith('R1', 's1')
    await api.onLandingStarted({ hostMode: true })
    expect(d.currentView.value).toBe('auth')
    m.auth.value = true
    await api.onLandingStarted({ hostMode: true })
    expect(d.currentView.value).toBe('sessions')
    await api.onLandingStarted({})
    expect(d._startSessionView).toHaveBeenCalled()
  })

  it('ログインの後: 送り切ってから読む。残ったら読まずに知らせる', async () => {
    await api.onAuthDone()
    expect(d.currentView.value).toBe('sessions')
    expect(m.calls).toEqual(['refreshMe', 'drain', 'pull'])
    m.calls = []; m.left = 2
    await api.onAuthDone()
    expect(m.calls).toEqual(['refreshMe', 'drain'])
    expect(d.showToast).toHaveBeenCalledWith('未送信の変更が2件残っています。送信できるまでこの端末の内容を表示します', 6000, 'warning')
  })

  it('スタッフの参加: ホームへ行き、名前を添えて迎える', () => {
    m.staff.value = { name: '花子' }
    api.onStaffJoined()
    expect(d.currentView.value).toBe('sessions')
    expect(d.showToast).toHaveBeenCalledWith('参加が承認されました。花子さん、ようこそ', 4000, 'success')
  })

  it('アカウント削除の後はランディングへ', () => {
    menu.showDeleteAccount.value = true
    d.currentView.value = 'sessions'
    api.onAccountDeleted()
    expect(menu.showDeleteAccount.value).toBe(false)
    expect(d.currentView.value).toBe('landing')
  })
})
