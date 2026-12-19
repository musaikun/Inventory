// 品目名が文字でないメッセージは受けない（ルームは品目名が空でなければそのまま中継する）。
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

async function join() {
  const p = sync.useSync().joinRoom('ROOMAA')
  const ws = MockWebSocket.instances.at(-1)
  ws._open()
  ws._recv({ type: 'joined', inventory: {}, participants: [], messages: [], auditLog: [], isSessionActive: true, sessionId: 's1' })
  await p
  return ws
}

describe('品目名が文字でないメッセージ', () => {
  it('在庫・発注・備考・印・入力中の知らせを受けない', async () => {
    const calls = []
    sync.setInventoryCallbacks((...a) => calls.push(['update', ...a]), (...a) => calls.push(['remove', ...a]))
    sync.setOrderCallbacks((...a) => calls.push(['order', ...a]), (...a) => calls.push(['orderRemove', ...a]))
    sync.setNoteCallbacks((...a) => calls.push(['note', ...a]), () => {})
    sync.setRecountFlagCallback((...a) => calls.push(['flag', ...a]))
    sync.setConflictNotifyCallback((...a) => calls.push(['conflict', ...a]))
    const ws = await join()
    for (const ingredient of [5, true, { a: 1 }, ['なす']]) {
      ws._recv({ type: 'update', ingredient, qty: 1, fromDeviceId: 'g1' })
      ws._recv({ type: 'remove', ingredient, fromDeviceId: 'g1' })
      ws._recv({ type: 'order_update', ingredient, orderQty: 1, fromDeviceId: 'g1' })
      ws._recv({ type: 'order_remove', ingredient, fromDeviceId: 'g1' })
      ws._recv({ type: 'note', ingredient, text: 'x', fromDeviceId: 'g1' })
      ws._recv({ type: 'recount_flag', ingredient, on: true, fromDeviceId: 'g1' })
      ws._recv({ type: 'typing', ingredient, deviceId: 'g1', active: true })
      ws._recv({ type: 'conflict_notify', ingredient, fromName: '鈴木' })
    }
    expect(calls).toEqual([])
    expect(Object.keys(sync.typingMap)).toEqual([])
    // 文字なら受ける
    ws._recv({ type: 'update', ingredient: '5', qty: 1, fromDeviceId: 'g1' })
    expect(calls.map(c => c.slice(0, 3))).toEqual([['update', '5', 1]])
  })

  it('止める品目の一覧は文字だけを止める（配列でなければ全部解く）', async () => {
    const ws = await join()
    ws._recv({ type: 'conflict_lock', ingredients: ['なす', 5, null, 'トマト'] })
    expect([...sync.lockedIngredients]).toEqual(['なす', 'トマト'])
    ws._recv({ type: 'conflict_lock', ingredients: 'なす' })
    expect([...sync.lockedIngredients]).toEqual([])
  })
})

describe('ゲストがホストへ送る競合の知らせ', () => {
  it('名前・単位は文字だけを送る（文字でなければ空。名前が空なら端末名）', async () => {
    const local = { なす: { qty: 1, unit: 3, enteredBy: 7, localEntry: true, updatedAt: Date.now() } }
    sync.registerInventoryGetter(() => local)
    const ws = await join()
    ws._recv({ type: 'update', ingredient: 'なす', qty: 2, unit: { x: 1 }, enteredBy: '佐藤', fromDeviceId: 'g1' })
    const sent = ws.sent.map(x => JSON.parse(x)).filter(m => m.type === 'conflict_notify')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ ingredient: 'なす', guestQty: 1, guestUnit: '', hostQty: 2, hostUnit: '' })
    expect(typeof sent[0].fromName).toBe('string')
  })
})
