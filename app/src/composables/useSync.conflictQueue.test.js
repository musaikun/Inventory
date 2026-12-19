// まとめ役（ホスト）の競合の待ち行列（REF-001 で syncConflicts.ts へ移す前に今の動きを留めた）。
// 同じ品目は1件にまとめる・ゲストからの通知は最初の値を残す・解決したら外して止めを解く・
// 参加者が来たら止めを送り直す・ルームを離れたら捨てる。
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
let deviceId
beforeEach(async () => {
  vi.useFakeTimers()
  MockWebSocket.instances = []
  vi.stubGlobal('WebSocket', MockWebSocket)
  vi.stubEnv('VITE_SYNC_WORKER_URL', 'https://sync.example.dev')
  localStorage.clear()
  localStorage.setItem('_shop_code', 'ROOMAA')
  vi.resetModules()
  sync = await import('./useSync.js')
  ;({ deviceId } = await import('./useDeviceId.js'))
})

const joined = { type: 'joined', inventory: {}, participants: [], messages: [], auditLog: [], isSessionActive: true, sessionId: 's1' }

async function host(local) {
  sync.registerInventoryGetter(() => local)
  const queues = []
  const notices = []
  sync.setConflictQueueCallback(q => queues.push(q))
  sync.setConflictNotifyCallback((item, from) => notices.push([item, from]))
  const p = sync.useSync().createRoom()
  const ws = MockWebSocket.instances.at(-1)
  ws._open()
  ws._recv(joined)
  await p
  return { ws, queues, notices }
}

const locks = ws => ws.sent.map(s => JSON.parse(s)).filter(m => m.type === 'conflict_lock').map(m => m.ingredients)

describe('ホストの競合の待ち行列', () => {
  it('同じ品目に続けて届いた更新は1件にまとめ、後の値で置き換える', async () => {
    const local = { なす: { qty: 1, unit: '', localEntry: true, updatedAt: Date.now() } }
    const { ws, queues, notices } = await host(local)
    ws._recv({ type: 'update', ingredient: 'なす', qty: 2, unit: '本', enteredBy: '鈴木', fromDeviceId: 'other' })
    ws._recv({ type: 'update', ingredient: 'なす', qty: 3, unit: '本', enteredBy: '佐藤', fromDeviceId: 'other2' })
    expect(queues.at(-1)).toHaveLength(1)
    expect(queues.at(-1)[0]).toMatchObject({ ingredient: 'なす', remoteQty: 3, remoteBy: '佐藤' })
    expect(locks(ws).at(-1)).toEqual(['なす'])
    expect([...sync.lockedIngredients]).toEqual(['なす'])
    expect(notices).toEqual([['なす', '鈴木'], ['なす', '佐藤']])
  })

  it('ゲストからの競合の通知は、同じ品目が既にあれば最初の値を残し、待ち行列を知らせ直さない', async () => {
    const { ws, queues, notices } = await host({})
    ws._recv({ type: 'conflict_notify', ingredient: 'トマト', fromName: '鈴木', guestQty: 5, guestUnit: '個', hostQty: 4, hostUnit: '個' })
    ws._recv({ type: 'conflict_notify', ingredient: 'トマト', fromName: '佐藤', guestQty: 9, guestUnit: '個', hostQty: 4, hostUnit: '個' })
    expect(queues).toHaveLength(1)
    expect(queues[0]).toEqual([{ ingredient: 'トマト', remoteQty: 5, remoteUnit: '個', remoteBy: '鈴木', local: { qty: 4, unit: '個' } }])
    expect(locks(ws)).toEqual([['トマト']])
    expect(notices).toEqual([['トマト', '鈴木'], ['トマト', '佐藤']])
  })

  it('解決した品目は外し、残りだけを止め直す', async () => {
    const { ws, queues } = await host({})
    ws._recv({ type: 'conflict_notify', ingredient: 'トマト', fromName: '鈴木', guestQty: 5, hostQty: 4 })
    ws._recv({ type: 'conflict_notify', ingredient: 'なす', fromName: '鈴木', guestQty: 2, hostQty: 1 })
    sync.dismissConflict('トマト')
    expect(queues.at(-1).map(c => c.ingredient)).toEqual(['なす'])
    expect(locks(ws).at(-1)).toEqual(['なす'])
    sync.dismissConflict('なす')
    expect(queues.at(-1)).toEqual([])
    expect(locks(ws).at(-1)).toEqual([])
    expect(sync.lockedIngredients.size).toBe(0)
  })

  it('解決待ちがあるときに参加者が来たら止めを送り直す。無ければ送らない', async () => {
    const { ws } = await host({})
    const me = { deviceId, deviceName: '自分' }
    ws._recv({ type: 'participants', list: [me, { deviceId: 'g1', deviceName: '鈴木' }] })
    expect(locks(ws)).toEqual([])
    ws._recv({ type: 'conflict_notify', ingredient: 'トマト', fromName: '鈴木', guestQty: 5, hostQty: 4 })
    ws._recv({ type: 'participants', list: [me, { deviceId: 'g1', deviceName: '鈴木' }, { deviceId: 'g2', deviceName: '佐藤' }] })
    expect(locks(ws)).toEqual([['トマト'], ['トマト']])
  })

  it('ルームを離れたら待ち行列も止めた品目も捨てる', async () => {
    const first = await host({})
    first.ws._recv({ type: 'conflict_notify', ingredient: 'トマト', fromName: '鈴木', guestQty: 5, hostQty: 4 })
    sync.resetAccountData()
    expect(sync.lockedIngredients.size).toBe(0)
    localStorage.setItem('_shop_code', 'ROOMAA')
    const { ws, queues } = await host({})
    ws._recv({ type: 'participants', list: [{ deviceId, deviceName: '自分' }, { deviceId: 'g1', deviceName: '鈴木' }] })
    expect(locks(ws)).toEqual([])
    ws._recv({ type: 'conflict_notify', ingredient: 'なす', fromName: '鈴木', guestQty: 2, hostQty: 1 })
    expect(queues.at(-1).map(c => c.ingredient)).toEqual(['なす'])
  })
})
