// 再読み込みのあとのセッションの戻し方（useSync.ts の restoreSession・getSavedGuestSession）。
import { describe, it, expect, beforeEach, vi } from 'vitest'

class MockWebSocket {
  static OPEN = 1
  static CONNECTING = 0
  static CLOSING = 2
  static CLOSED = 3
  static instances = []
  constructor(url) {
    this.url = url
    this.readyState = MockWebSocket.CONNECTING
    this.sent = []
    this.onopen = this.onmessage = this.onerror = this.onclose = null
    MockWebSocket.instances.push(this)
  }
  send(d) { this.sent.push(d) }
  close() {
    if (this.readyState === MockWebSocket.CLOSED) return
    this.readyState = MockWebSocket.CLOSED
    this.onclose?.()
  }
  _open() { this.readyState = MockWebSocket.OPEN; this.onopen?.() }
  _recv(obj) { this.onmessage?.({ data: JSON.stringify(obj) }) }
}

let sync
beforeEach(async () => {
  vi.useFakeTimers()
  MockWebSocket.instances = []
  vi.stubGlobal('WebSocket', MockWebSocket)
  vi.stubEnv('VITE_SYNC_WORKER_URL', 'https://sync.example.dev')
  localStorage.clear()
  localStorage.setItem('_shop_code', 'ROOMAA')
  vi.resetModules()
  sync = await import('./useSync.js')
})

const save = v => localStorage.setItem('_sync_session_v1', typeof v === 'string' ? v : JSON.stringify(v))

describe('再読み込みのあとのセッションの戻し方', () => {
  it('ホストのセッションは、同じルーム・種類へつなぎ直す', () => {
    save({ roomCode: 'ROOMAA', roomType: 'order', mode: 'hosting', sessionId: 's1' })
    sync.restoreSession()
    const { state } = sync.useSync()
    expect(MockWebSocket.instances.map(w => w.url)).toEqual(['wss://sync.example.dev/room/ROOMAA/ws?type=order'])
    expect(state.mode).toBe('hosting')
    expect(state.roomType).toBe('order')
  })

  it('ゲストのセッションは自動で戻さず、確かめる口で返す', () => {
    save({ roomCode: 'ROOMBB', mode: 'joining' })
    sync.restoreSession()
    expect(MockWebSocket.instances).toHaveLength(0)
    expect(sync.getSavedGuestSession()).toEqual({ roomCode: 'ROOMBB', mode: 'joining' })
  })

  it('読めない・形の違う保存は戻さない', () => {
    for (const v of ['{', 'null', '3', { mode: 'hosting' }, { roomCode: 12, mode: 'hosting' }, { roomCode: 'ROOMAA', mode: 'other' }]) {
      save(v)
      sync.restoreSession()
      expect(sync.getSavedGuestSession()).toBe(null)
    }
    expect(MockWebSocket.instances).toHaveLength(0)
    expect(sync.useSync().state.mode).toBe('idle')
  })
})

describe('ゲストの再読み込みとつなぎ直し（招待の鍵。SYNC-006）', () => {
  const last = () => MockWebSocket.instances.at(-1)
  const joinKey = ws => JSON.parse(ws.sent.find(d => JSON.parse(d).type === 'join')).joinSessionId
  const join = async (sid) => {
    const p = sync.useSync().joinRoom('ROOMBB', sid)
    last()._open()
    return p
  }

  it('入ったルームの鍵を残し、開き直した直後（返事の前）でも失わない', async () => {
    const p = join('s1')
    expect(sync.getSavedGuestSession()).toMatchObject({ roomCode: 'ROOMBB', mode: 'joining', sessionId: 's1' })
    last()._recv({ type: 'joined', inventory: {}, sessionId: 's1', isSessionActive: true })
    await p
    expect(sync.getSavedGuestSession().sessionId).toBe('s1')
  })

  it('まとめ役が新しい棚卸を始めたら、新しい鍵で戻る・つなぎ直す', async () => {
    const p = join('s1')
    last()._recv({ type: 'joined', inventory: {}, sessionId: 's1', isSessionActive: true })
    await p
    last()._recv({ type: 'session_started', sessionId: 's2', inventory: {} })
    expect(sync.getSavedGuestSession().sessionId).toBe('s2')
    last().close()
    await vi.advanceTimersByTimeAsync(2000)
    last()._open()
    expect(MockWebSocket.instances).toHaveLength(2)
    expect(joinKey(last())).toBe('s2')
  })
})
