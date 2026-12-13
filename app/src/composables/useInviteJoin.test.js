// 招待リンクから入る（composables/useInviteJoin.js）。
// ルームの口は差し替え、名前の訊き方・参加・結果の表示・URL の片付けを見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, reactive, computed } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useSync.js', () => ({
  useSync: () => ({ state: m.syncState, participantList: computed(() => m.participants), joinRoom: m.joinRoom }),
  fetchRoomStatus: async () => m.status,
  fetchRoomResult: async () => m.result,
}))
vi.mock('./useAuth.js', async () => { const { ref } = await import('vue'); return { isAuthenticated: ref(false) } })
vi.mock('./useDeviceId.js', async () => {
  const { ref } = await import('vue')
  const deviceName = ref('')
  return { deviceName, setDeviceName: (n) => { deviceName.value = n }, staffIdentity: ref(null) }
})
vi.mock('../utils/planLimits.js', () => ({ canJoinRoom: (n) => n < 2, FREE_DEVICE_LIMIT: 2 }))
const st = await import('./sessionScreenState.js')
const { deviceName, staffIdentity } = await import('./useDeviceId.js')
const { useInviteJoin } = await import('./useInviteJoin.js')

let d, api
beforeEach(() => {
  st.resetSessionScreenState()
  deviceName.value = ''
  staffIdentity.value = null
  window.history.replaceState(null, '', '/?store=ABC&s=s1&type=order&x=1')
  Object.assign(m, {
    syncState: reactive({ mode: 'guest', error: '' }), participants: [], status: null, result: null,
    joinRoom: vi.fn(async () => {}),
  })
  d = { currentView: ref('landing'), guestResult: ref(null), guestResultError: ref(''), openUpgrade: vi.fn(), showToast: vi.fn() }
  api = useInviteJoin(d)
})

describe('useInviteJoin', () => {
  it('名前を訊き、空なら止め、入れたら参加して招待を URL から外す', async () => {
    api._askNameAndJoin('ABC', 's1', 'order')
    expect(api.showNameModal.value).toBe(true)
    await api.onConfirmName()
    expect(api.pendingNameError.value).toBe(true)
    expect(m.joinRoom).not.toHaveBeenCalled()
    api.pendingName.value = '鈴木'
    await api.onConfirmName()
    expect(m.joinRoom).toHaveBeenCalledWith('ABC', 's1', 'order')
    expect(deviceName.value).toBe('鈴木')
    expect(st.sessionMode.value).toBe('order')
    expect(d.currentView.value).toBe('session')
    expect(window.location.search).toBe('?x=1')
    expect(d.showToast).toHaveBeenCalledWith('参加しました', 3000, 'join')
  })

  it('スタッフは名前を訊かずに入る', async () => {
    staffIdentity.value = { id: 'st1', name: '佐藤' }
    deviceName.value = '佐藤'
    api._askNameAndJoin('ABC')
    await Promise.resolve()
    expect(api.showNameModal.value).toBe(false)
    expect(m.joinRoom).toHaveBeenCalledWith('ABC', null, 'stock')
  })

  it('参加できなければ知らせて最初の画面へ戻し、招待は URL に残す', async () => {
    m.joinRoom.mockRejectedValue(new Error('x'))
    m.syncState.error = '部屋がありません'
    api._askNameAndJoin('ABC'); api.pendingName.value = '鈴木'
    await api.onConfirmName()
    expect(d.showToast).toHaveBeenCalledWith('部屋がありません', 5000, 'error')
    expect(d.currentView.value).toBe('landing')
    expect(window.location.search).toContain('store=ABC')
  })

  it('無料の台数を超えるならアップグレードを勧めて参加しない', async () => {
    m.participants = [1, 2]
    api._askNameAndJoin('ABC'); api.pendingName.value = '鈴木'
    await api.onConfirmName()
    expect(d.openUpgrade).toHaveBeenCalled()
    expect(m.joinRoom).not.toHaveBeenCalled()
  })

  it('完了したセッションのリンクは結果を読むだけ。閉じたら招待を外す', async () => {
    m.status = { isActive: true, sessionId: '別' }
    m.result = { items: [] }
    await api._enterStoreLink('ABC', 's1')
    expect(api.showNameModal.value).toBe(false)
    expect(d.guestResult.value).toEqual({ items: [] })
    expect(d.currentView.value).toBe('guest-result')
    api.onLeaveGuestResult()
    expect(window.location.search).toBe('?x=1')
    expect(d.currentView.value).toBe('landing')
  })

  it('ライブ中のリンクは名前を訊いて参加する', async () => {
    m.status = { isActive: true, sessionId: 's1' }
    await api._enterStoreLink('ABC', 's1', 'stock')
    expect(api.showNameModal.value).toBe(true)
  })
})
