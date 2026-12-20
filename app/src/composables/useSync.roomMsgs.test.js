// ルームそのもののメッセージの処理（REF-001 で syncRoomMsgs.ts へ移す前に今の動きを留めた）。
// 完了の報告・チャット・変更履歴・セッションの始まりと終わり・受付・解散・エラー・入力中。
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

async function open(asHost = false) {
  const s = sync.useSync()
  const p = asHost ? s.createRoom() : s.joinRoom('ROOMBB')
  const ws = MockWebSocket.instances.at(-1)
  ws._open()
  ws._recv(joined)
  await p
  return { ws, s }
}

describe('完了の報告', () => {
  it('報告した人に印を付け、自分の報告は画面へ知らせない。締めは印を付けない', async () => {
    const done = []
    sync.setDoneCallback((...a) => done.push(a))
    const { ws, s } = await open()
    ws._recv({ type: 'participants', list: [{ deviceId, deviceName: '自分' }, { deviceId: 'g1', deviceName: '鈴木' }, { deviceId: 'g2', deviceName: '佐藤' }] })
    ws._recv({ type: 'done', deviceName: '鈴木', fromDeviceId: 'g1' })
    ws._recv({ type: 'done', deviceName: '佐藤', isFinal: true, fromDeviceId: 'g2' })
    ws._recv({ type: 'done', deviceName: '自分', fromDeviceId: deviceId })
    expect(s.participants.g1.isDone).toBe(true)
    expect(s.participants.g2.isDone).toBe(false)
    expect(done).toEqual([['鈴木', false], ['佐藤', true]])
  })
})

describe('チャット', () => {
  it('同じ ID は1回だけ積み、自分の分は未読にしない。取り消しで消す', async () => {
    const seen = []
    sync.setMessageCallback(m => seen.push(m.id))
    const { ws, s } = await open()
    ws._recv({ type: 'message', id: 'm1', text: 'a', senderId: 'g1' })
    ws._recv({ type: 'message', id: 'm1', text: 'a', senderId: 'g1' })
    ws._recv({ type: 'message', id: 'm2', text: 'b', senderId: deviceId })
    expect(s.messages.map(m => m.id)).toEqual(['m1', 'm2'])
    expect(s.unreadCount.value).toBe(1)
    expect(seen).toEqual(['m1', 'm1', 'm2'])
    ws._recv({ type: 'message_deleted', id: 'm1' })
    expect(s.messages.map(m => m.id)).toEqual(['m2'])
  })
})

describe('変更履歴', () => {
  it('同じ ID は1回だけ積み、そのたびに D1 へ残すよう知らせる', async () => {
    const saved = []
    sync.setAuditEntryCallback(e => saved.push(e.id))
    const { ws, s } = await open()
    ws._recv({ type: 'audit_entry', entry: { id: 'a1', at: 1 } })
    ws._recv({ type: 'audit_entry', entry: { id: 'a1', at: 1 } })
    expect(s.auditLog.map(e => e.id)).toEqual(['a1'])
    expect(saved).toEqual(['a1'])
  })
})

describe('セッションの始まりと終わり', () => {
  it('新しいセッション: 完了の印を外し、発注をまとめて当て、ゲストは全部を取り直す', async () => {
    const orders = []
    let fresh = 0
    sync.setOrdersSnapshotCallback(o => orders.push(o))
    sync.setNewSessionStartedCallback(() => { fresh++ })
    const { ws, s } = await open()
    ws._recv({ type: 'participants', list: [{ deviceId, deviceName: '自分' }, { deviceId: 'g1', deviceName: '鈴木', isDone: true }] })
    ws._recv({ type: 'session_started', sessionId: 's2', orders: { なす: { orderQty: 1 } } })
    expect(s.participants.g1.isDone).toBe(false)
    expect(orders).toEqual([{ なす: { orderQty: 1 } }])
    expect(fresh).toBe(1)
    expect(s.state.sessionId).toBe('s2')
  })

  it('同じセッションの再開では印を残し、取り直さない', async () => {
    let fresh = 0
    sync.setNewSessionStartedCallback(() => { fresh++ })
    const { ws, s } = await open()
    ws._recv({ type: 'participants', list: [{ deviceId, deviceName: '自分' }, { deviceId: 'g1', deviceName: '鈴木', isDone: true }] })
    ws._recv({ type: 'session_started', sessionId: 's1' })
    expect(s.participants.g1.isDone).toBe(true)
    expect(fresh).toBe(0)
  })

  it('終わりは状態を止め、画面へ知らせる', async () => {
    const ended = []
    sync.setSessionEndedCallback((...a) => ended.push(a))
    const { ws, s } = await open()
    ws._recv({ type: 'session_ended', status: 'completed', sessionId: 's1', itemCount: 3 })
    expect(s.state.isSessionActive).toBe(false)
    expect(ended).toEqual([['completed', 's1', 3]])
  })
})

describe('受付・解散・エラー', () => {
  it('受付の状態は真偽にして持つ', async () => {
    const { ws, s } = await open()
    ws._recv({ type: 'guests_state', closed: 'yes' })
    expect(s.state.guestsClosed).toBe(true)
    ws._recv({ type: 'guests_state' })
    expect(s.state.guestsClosed).toBe(false)
  })

  it('受付が止まったときに外れるのはゲストだけ', async () => {
    const left = []
    sync.setGuestLeaveCallback(r => left.push(r))
    const { ws, s } = await open(true)
    ws._recv({ type: 'guests_closed' })
    expect(s.state.mode).toBe('hosting')
    expect(left).toEqual([])
  })

  it('解散は画面へ知らせる', async () => {
    let dissolved = 0
    sync.setDissolvedCallback(() => { dissolved++ })
    const { ws, s } = await open()
    ws._recv({ type: 'dissolved' })
    expect(dissolved).toBe(1)
    expect(s.state.mode).toBe('idle')
  })

  it('名前の変更を断られたら前の名前へ戻し、その戻しは送り直さない', async () => {
    const { deviceName } = await import('./useDeviceId.js')
    const taken = []
    sync.setNameTakenCallback(n => { taken.push(n); deviceName.value = n })
    const { ws } = await open()
    const before = deviceName.value
    deviceName.value = '鈴木'
    await Promise.resolve()
    ws.sent.length = 0
    ws._recv({ type: 'error', code: 'name_taken', context: 'rename' })
    await Promise.resolve()
    expect(taken).toEqual([before])
    expect(ws.sent.map(x => JSON.parse(x)).filter(m => m.type === 'rename')).toEqual([])
  })

  it('セッションが始まっていないと言われたら、ルームから外れる', async () => {
    const { ws, s } = await open()
    ws._recv({ type: 'error', code: 'session_not_active' })
    expect(s.state.mode).toBe('idle')
    expect(s.state.roomCode).toBe(null)
    expect(s.state.error).toBeTruthy()
  })
})

describe('入力中・参加者', () => {
  it('自分の入力中は出さない', async () => {
    const { ws } = await open()
    ws._recv({ type: 'typing', ingredient: 'なす', deviceId, deviceName: '自分', active: true })
    expect(sync.typingMap['なす']).toBeUndefined()
  })

  it('参加者の一覧に自分を入れ直す', async () => {
    const { ws, s } = await open()
    ws._recv({ type: 'participants', list: [{ deviceId: 'g1', deviceName: '鈴木' }] })
    expect(s.participants[deviceId]?.isMe).toBe(true)
  })
})

describe('セッションの始まりで知った版を、つながり直したときに使う（SYNC-005）', () => {
  it('session_started の版', async () => {
    const local = {}
    sync.registerInventoryGetter(() => local)
    const p = sync.useSync().joinRoom('ROOMBB')
    const ws1 = MockWebSocket.instances.at(-1)
    ws1._open()
    ws1._recv({ ...joined, rev: 1 })
    await p
    ws1._recv({ type: 'session_started', sessionId: 's1', rev: 5 })
    ws1.close()
    vi.advanceTimersByTime(500)
    local['なす'] = { qty: 4, unit: '', enteredBy: '鈴木', updatedAt: Date.now(), localEntry: true }
    vi.advanceTimersByTime(1100)
    const ws2 = MockWebSocket.instances.at(-1)
    ws2._open()
    ws2._recv({ ...joined, rev: 5, inventory: { なす: { qty: 2, unit: '', rev: 4, updatedAt: Date.now() + 60_000 } } })
    const sent = ws2.sent.map(x => JSON.parse(x))
    expect(sent.filter(m => m.type === 'conflict_notify')).toEqual([])
    expect(sent.filter(m => m.type === 'update').map(m => [m.ingredient, m.qty])).toEqual([['なす', 4]])
  })
})
