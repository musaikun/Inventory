import { describe, it, expect, beforeEach, vi } from 'vitest'
import { nextTick } from 'vue'

// 端末名を変えたら、つながっているときだけ rename を送る（つながっていなければ送らない）
class MockWebSocket {
  static OPEN = 1
  static CONNECTING = 0
  static CLOSED = 3
  static instances = []
  constructor() {
    this.readyState = MockWebSocket.CONNECTING
    this.sent = []
    MockWebSocket.instances.push(this)
  }
  send(d) { this.sent.push(d) }
  close() { this.readyState = MockWebSocket.CLOSED; this.onclose?.() }
  _open() { this.readyState = MockWebSocket.OPEN; this.onopen?.() }
  _recv(obj) { this.onmessage?.({ data: JSON.stringify(obj) }) }
}

let sync, device
beforeEach(async () => {
  MockWebSocket.instances = []
  vi.stubGlobal('WebSocket', MockWebSocket)
  vi.stubEnv('VITE_SYNC_WORKER_URL', 'https://sync.example.dev')
  localStorage.clear()
  localStorage.setItem('inv_store_code', 'ROOMAA')
  vi.resetModules()
  sync = await import('./useSync.js')
  device = await import('./useDeviceId.js')
})

const renames = (ws) => ws.sent.map(d => JSON.parse(d)).filter(m => m.type === 'rename')

describe('端末名の変更', () => {
  it('つながっていれば rename を送る', async () => {
    const p = sync.useSync().joinRoom('ROOMBB')
    const ws = MockWebSocket.instances[0]
    ws._open()
    ws._recv({ type: 'joined', inventory: {}, participants: [], messages: [], auditLog: [], isSessionActive: true, sessionId: 's1' })
    await p
    device.deviceName.value = '厨房のスマホ'
    await nextTick()
    expect(renames(ws)).toEqual([{ type: 'rename', deviceName: '厨房のスマホ' }])
  })

  it('つながっていなければ送らない', async () => {
    sync.useSync().joinRoom('ROOMBB').catch(() => {})
    const ws = MockWebSocket.instances[0]   // まだ開いていない
    device.deviceName.value = '別の名前'
    await nextTick()
    expect(renames(ws)).toEqual([])
  })
})
