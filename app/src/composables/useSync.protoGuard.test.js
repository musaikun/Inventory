// ルームから来る端末の ID（__proto__ など）で Object.prototype を書き換えない（CodeQL の指摘）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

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
  close() { this.readyState = MockWebSocket.CLOSED; this.onclose?.() }
  _open() { this.readyState = MockWebSocket.OPEN; this.onopen?.() }
  _recv(obj) { this.onmessage?.({ data: JSON.stringify(obj) }) }
}

let sync
beforeEach(async () => {
  MockWebSocket.instances = []
  vi.stubGlobal('WebSocket', MockWebSocket)
  vi.stubEnv('VITE_SYNC_WORKER_URL', 'https://sync.example.dev')
  localStorage.clear()
  localStorage.setItem(STORAGE_KEYS.shopCode, 'SHOPAA')
  vi.resetModules()
  sync = await import('./useSync.js')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('参加者の ID が __proto__ でも Object.prototype を書き換えない', () => {
  it('参加者の一覧と完了の知らせの両方で無視する', async () => {
    const api = sync.useSync()
    const p = api.createRoom('stock')
    const ws = MockWebSocket.instances.at(-1)
    ws._open()
    ws._recv({ type: 'joined', inventory: {}, participants: [], messages: [], auditLog: [], isSessionActive: true, sessionId: 's1', hostToken: 't' })
    await p
    // JSON.parse は __proto__ を自分の項目として持つ（攻撃の形）
    ws.onmessage({ data: '{"type":"participants","list":[{"deviceId":"__proto__","deviceName":"x","isDone":true},{"deviceId":"d2","deviceName":"花子"}]}' })
    ws.onmessage({ data: '{"type":"done","fromDeviceId":"__proto__","deviceName":"x","isFinal":false}' })
    expect(({}).isDone).toBeUndefined()
    expect(({}).name).toBeUndefined()
    expect(Object.hasOwn(api.participants, '__proto__')).toBe(false)
    expect(api.participants.d2?.name).toBe('花子')
  })
})
