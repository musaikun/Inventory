// ルームを離れたときの片付け（REF-001 で syncLifecycle.ts へ移す前に今の動きを留めた）。
// 待っていた再接続をしない・品目の追加申請と受付の停止を消す・期待していたセッションを忘れる。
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

const joined = { type: 'joined', inventory: {}, participants: [], messages: [], auditLog: [], isSessionActive: true, sessionId: 's1' }

async function host(extra = {}) {
  const p = sync.useSync().createRoom()
  const ws = MockWebSocket.instances.at(-1)
  ws._open()
  ws._recv({ ...joined, ...extra })
  await p
  return ws
}

describe('ルームを離れたときの片付け', () => {
  it('生存確認を止め、待っていた再接続もしない', async () => {
    const ws = await host()
    vi.advanceTimersByTime(25_000)
    expect(ws.sent.filter(x => JSON.parse(x).type === 'ping')).toHaveLength(1)
    // 切れて再接続を待っている間に離れる
    ws.close()
    sync.resetAccountData()
    const n = MockWebSocket.instances.length
    vi.advanceTimersByTime(120_000)
    expect(MockWebSocket.instances).toHaveLength(n)
    expect(ws.sent.filter(x => JSON.parse(x).type === 'ping')).toHaveLength(1)
  })

  it('品目の追加申請と受付の停止を消す', async () => {
    const ws = await host({ guestsClosed: true })
    const s = sync.useSync()
    ws._recv({ type: 'item_add_request', requestId: 'r1', name: 'ピーマン', fromDeviceId: 'g1' })
    expect(sync.pendingItemRequests).toHaveLength(1)
    expect(s.state.guestsClosed).toBe(true)
    sync.resetAccountData()
    expect(sync.pendingItemRequests).toHaveLength(0)
    expect(s.state.guestsClosed).toBe(false)
  })

  it('期待していたセッションを忘れる（離れた後に作ったルームで、前のセッションの在庫を当てない）', async () => {
    const applied = []
    sync.setInventoryCallbacks((name, qty) => applied.push([name, qty]), () => {})
    sync.setExpectedSessionId('s1')
    sync.resetAccountData()
    await host({ inventory: { なす: { qty: 2, unit: '' } } })
    expect(applied).toEqual([])
  })
})
