// ルームにいる人・入力中の表示（REF-001 で syncPresence.ts へ移す前に今の動きを留めた）。
// 入退室の知らせ・退出した人を消す・名前が変わったら変更履歴の名前も直す・__proto__ などの ID は入れない・
// 入力中は10秒で消える・本人の取り消しだけで消える・退出で消える・ルームを離れたら未読を0に。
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
  vi.resetModules()
  sync = await import('./useSync.js')
  ;({ deviceId } = await import('./useDeviceId.js'))
})

const joined = { type: 'joined', inventory: {}, participants: [], messages: [], auditLog: [], isSessionActive: true, sessionId: 's1' }

async function join() {
  const s = sync.useSync()
  const p = s.joinRoom('ROOMAA')
  const ws = MockWebSocket.instances.at(-1)
  ws._open()
  ws._recv(joined)
  await p
  return { ws, s }
}

describe('参加者', () => {
  it('入室・退出を画面へ知らせ、退出した人は一覧から消す', async () => {
    const joins = []
    const leaves = []
    sync.setParticipantJoinCallback(n => joins.push(n))
    sync.setParticipantLeaveCallback(n => leaves.push(n))
    const { ws, s } = await join()
    const me = { deviceId, deviceName: '自分' }
    ws._recv({ type: 'participants', list: [me, { deviceId: 'g1', deviceName: '鈴木' }] })
    expect(joins).toEqual(['鈴木'])
    expect(Object.keys(s.participants)).toContain('g1')
    ws._recv({ type: 'participants', list: [me] })
    expect(leaves).toEqual(['鈴木'])
    expect(Object.keys(s.participants)).not.toContain('g1')
  })

  it('名前が変わったら、その人の変更履歴の名前も直す', async () => {
    const { ws, s } = await join()
    const me = { deviceId, deviceName: '自分' }
    ws._recv({ type: 'participants', list: [me, { deviceId: 'g1', actorId: 'a1', deviceName: '鈴木' }] })
    sync.addLocalAuditEntry({ id: 'x1', enteredById: 'a1', enteredBy: '鈴木' })
    sync.addLocalAuditEntry({ id: 'x2', enteredById: 'g1', enteredBy: '鈴木' })
    sync.addLocalAuditEntry({ id: 'x3', enteredById: 'other', enteredBy: '佐藤' })
    ws._recv({ type: 'participants', list: [me, { deviceId: 'g1', actorId: 'a1', deviceName: '鈴木（厨房）' }] })
    expect(s.auditLog.map(e => e.enteredBy)).toEqual(['鈴木（厨房）', '鈴木（厨房）', '佐藤'])
  })

  it('完了の印を一覧に写す', async () => {
    const { ws, s } = await join()
    ws._recv({ type: 'participants', list: [{ deviceId, deviceName: '自分' }, { deviceId: 'g1', deviceName: '鈴木', isDone: true }, { deviceId: 'g2', deviceName: '佐藤' }] })
    expect(s.participants.g1.isDone).toBe(true)
    expect(s.participants.g2.isDone).toBe(false)
  })

  it('__proto__・constructor・prototype の ID は一覧に入れない', async () => {
    const { ws, s } = await join()
    ws._recv({ type: 'participants', list: [{ deviceId, deviceName: '自分' }, { deviceId: 'constructor', deviceName: 'x' }, { deviceId: 'prototype', deviceName: 'y' }] })
    expect(Object.keys(s.participants)).not.toContain('constructor')
    expect(Object.keys(s.participants)).not.toContain('prototype')
  })
})

describe('入力中の表示', () => {
  it('10秒届かなければ消える', async () => {
    const { ws } = await join()
    ws._recv({ type: 'typing', ingredient: 'なす', deviceId: 'g1', deviceName: '鈴木', active: true })
    expect(sync.typingMap['なす']?.name).toBe('鈴木')
    vi.advanceTimersByTime(9_999)
    expect(sync.typingMap['なす']).toBeTruthy()
    vi.advanceTimersByTime(1)
    expect(sync.typingMap['なす']).toBeUndefined()
  })

  it('取り消しは入れている本人のものだけ効く', async () => {
    const { ws } = await join()
    ws._recv({ type: 'typing', ingredient: 'なす', deviceId: 'g1', deviceName: '鈴木', active: true })
    ws._recv({ type: 'typing', ingredient: 'なす', deviceId: 'g2', active: false })
    expect(sync.typingMap['なす']?.name).toBe('鈴木')
    ws._recv({ type: 'typing', ingredient: 'なす', deviceId: 'g1', active: false })
    expect(sync.typingMap['なす']).toBeUndefined()
  })

  it('退出した人の入力中は消す', async () => {
    const { ws } = await join()
    const me = { deviceId, deviceName: '自分' }
    ws._recv({ type: 'participants', list: [me, { deviceId: 'g1', deviceName: '鈴木' }] })
    ws._recv({ type: 'typing', ingredient: 'なす', deviceId: 'g1', deviceName: '鈴木', active: true })
    ws._recv({ type: 'participants', list: [me] })
    expect(sync.typingMap['なす']).toBeUndefined()
  })
})

describe('ルームを離れたとき', () => {
  it('未読を0にする', async () => {
    const { ws, s } = await join()
    ws._recv({ type: 'message', id: 'm1', text: 'こんにちは', senderId: 'g1' })
    expect(s.unreadCount.value).toBe(1)
    sync.resetAccountData()
    expect(s.unreadCount.value).toBe(0)
  })
})
