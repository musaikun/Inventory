// 送る口の形（REF-001 で syncSend.ts へ移す前に今の動きを留めた）。
// 開いていれば RoomClientMsg の形で送る・閉じていれば送らない・欠けた値の埋め方・session_start がまとめて送る中身。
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
  vi.resetModules()
  sync = await import('./useSync.js')
})

const joined = { type: 'joined', inventory: {}, participants: [], messages: [], auditLog: [], isSessionActive: false, sessionId: null }

async function open() {
  const s = sync.useSync()
  const p = s.joinRoom('ROOMAA')
  const ws = MockWebSocket.instances.at(-1)
  ws._open()
  ws._recv(joined)
  await p
  ws.sent.length = 0
  return { ws, s }
}
const sentOf = ws => ws.sent.map(x => JSON.parse(x))

describe('送る口', () => {
  it('欠けた値を埋めて送る', async () => {
    const { ws } = await open()
    sync.broadcastConfig({ order: ['なす'], units: { なす: '本' } })
    sync.broadcastUpdate('なす', 3, null, '鈴木', true)
    sync.broadcastUpdate('トマト', 1, '個')
    sync.broadcastOrderUpdate('なす', 2, null, null, '鈴木')
    sync.broadcastOrderUpdate('トマト', 12, 'ケース', 6)
    sync.broadcastRecountFlag('なす', 1)
    sync.broadcastRecountFlag('なす', 0)
    sync.broadcastNote('なす', undefined)
    sync.broadcastItemAddRequest('ピーマン', undefined, null, 'r1')
    expect(sentOf(ws)).toEqual([
      { type: 'config', order: ['なす'], units: { なす: '本' } },
      { type: 'update', ingredient: 'なす', qty: 3, unit: '', enteredBy: '鈴木', isAdd: true },
      { type: 'update', ingredient: 'トマト', qty: 1, unit: '個', enteredBy: '', isAdd: false },
      { type: 'order_update', ingredient: 'なす', orderQty: 2, unit: '', lot: 1, enteredBy: '鈴木' },
      { type: 'order_update', ingredient: 'トマト', orderQty: 12, unit: 'ケース', lot: 6, enteredBy: '' },
      { type: 'recount_flag', ingredient: 'なす', on: true },
      { type: 'recount_flag', ingredient: 'なす', on: false },
      { type: 'note', ingredient: 'なす', text: '' },
      { type: 'item_add_request', name: 'ピーマン', unit: '', code: '', requestId: 'r1' },
    ])
  })

  it('session_start は今の在庫・品目・印・発注・備考をまとめて送り、セッションを始めた状態にする', async () => {
    sync.registerInventoryGetter(() => ({ なす: { qty: 1 } }))
    sync.registerConfigGetter(() => ({ order: ['なす'] }))
    sync.registerRecountFlagsGetter(() => ({ なす: { by: '鈴木' } }))
    sync.registerOrdersGetter(() => ({ なす: { orderQty: 2 } }))
    sync.registerNotesGetter(() => ({ なす: { text: '傷あり' } }))
    const { ws, s } = await open()
    sync.broadcastSessionStart('s9')
    expect(sentOf(ws)).toEqual([{
      type: 'session_start', sessionId: 's9',
      inventory: { なす: { qty: 1 } }, config: { order: ['なす'] }, recountFlags: { なす: { by: '鈴木' } },
      orders: { なす: { orderQty: 2 } }, notes: { なす: { text: '傷あり' } },
    }])
    expect(s.state.sessionId).toBe('s9')
    expect(s.state.isSessionActive).toBe(true)
  })

  it('閉じていれば送らない。受付の切り替えは送れたかを返す', async () => {
    const { ws, s } = await open()
    expect(sync.setGuestsClosed('yes')).toBe(true)
    expect(sentOf(ws)).toEqual([{ type: 'guests_closed', closed: true }])
    ws.readyState = MockWebSocket.CLOSED
    ws.sent.length = 0
    expect(sync.setGuestsClosed(false)).toBe(false)
    sync.broadcastUpdate('なす', 3, '')
    sync.broadcastSessionStart('s2')
    expect(ws.sent).toEqual([])
    expect(s.state.sessionId).toBe(null)
  })
})
