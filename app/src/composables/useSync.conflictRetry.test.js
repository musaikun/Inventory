// 競合の知らせ直しと、見ていない間に消えた品目（SYNC-006）。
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
let shown
beforeEach(async () => {
  vi.useFakeTimers()
  MockWebSocket.instances = []
  vi.stubGlobal('WebSocket', MockWebSocket)
  vi.stubEnv('VITE_SYNC_WORKER_URL', 'https://sync.example.dev')
  localStorage.clear()
  localStorage.setItem('_shop_code', 'ROOMAA')
  vi.resetModules()
  sync = await import('./useSync.js')
  shown = {}
  sync.registerInventoryGetter(() => shown)
  sync.setInventoryCallbacks((item, qty, unit, by, at) => { shown[item] = { qty, unit, updatedAt: at ?? Date.now() } }, (item) => { delete shown[item] })
})

const last = () => MockWebSocket.instances.at(-1)
const of = (type) => last().sent.map(s => JSON.parse(s)).filter(m => m.type === type)
const joined = (more = {}) => ({ type: 'joined', inventory: {}, participants: [], messages: [], auditLog: [], applied: [], isSessionActive: true, sessionId: 's1', rev: 1, ...more })
async function enter(role, more) {
  const p = role === 'host' ? sync.useSync().createRoom() : sync.useSync().joinRoom('ROOMBB', 's1')
  last()._open(); last()._recv(joined(more))
  await p
}
const mine = (item, qty) => { shown[item] = { qty, unit: '', localEntry: true, updatedAt: Date.now(), enteredBy: '鈴木' } }
const theirs = (item, qty, rev) => last()._recv({ type: 'update', ingredient: item, qty, unit: '', enteredBy: '佐藤', fromDeviceId: 'other', rev, at: Date.now() })
async function back(more) {
  last().close()
  await vi.advanceTimersByTimeAsync(1600)
  last()._open(); last()._recv(joined(more))
}

describe('ゲスト: 答えが届くまで知らせ直す', () => {
  it('答えが無ければ知らせ直し、答えが届いたらやめて品目を動かせる', async () => {
    await enter('guest')
    mine('卵', 3); theirs('卵', 5, 2)
    expect(of('conflict_notify')).toMatchObject([{ ingredient: '卵', guestQty: 3, hostQty: 5 }])
    await vi.advanceTimersByTimeAsync(9000)
    expect(of('conflict_notify').length).toBeGreaterThan(1)
    last()._recv({ type: 'conflict_lock', ingredients: [] })
    expect([...sync.lockedIngredients]).toEqual(['卵'])
    theirs('卵', 8, 3)
    expect(shown['卵'].qty).toBe(8)
    expect(sync.lockedIngredients.size).toBe(0)
    const n = of('conflict_notify').length
    await vi.advanceTimersByTimeAsync(30_000)
    expect(of('conflict_notify')).toHaveLength(n)
  })

  it('24件が一度に重なっても、ルームの制限に当たらない数ずつ全部知らせる', async () => {
    await enter('guest')
    for (let i = 0; i < 24; i++) { mine(`品${i}`, 1); theirs(`品${i}`, 2, i + 2) }
    expect(of('conflict_notify')).toHaveLength(8)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(new Set(of('conflict_notify').map(m => m.ingredient)).size).toBe(24)
  })

  it('切れている間に答えが出ていればその値に揃え、出ていなければすぐ知らせ直す', async () => {
    await enter('guest')
    mine('卵', 3); theirs('卵', 5, 2)
    mine('なす', 3); theirs('なす', 5, 3)
    await back({ rev: 4, inventory: { 卵: { qty: 9, unit: '', rev: 4 }, なす: { qty: 5, unit: '', rev: 3 } } })
    expect(shown['卵'].qty).toBe(9)
    expect(shown['なす'].qty).toBe(3)
    expect(of('conflict_notify').map(m => m.ingredient)).toEqual(['なす'])
    expect([...sync.lockedIngredients]).toEqual(['なす'])
  })

  it('別の棚卸になったら、前の競合は知らせない', async () => {
    await enter('guest')
    mine('卵', 3); theirs('卵', 5, 2)
    last()._recv({ type: 'session_started', sessionId: 's2', rev: 3 })
    const n = of('conflict_notify').length
    await vi.advanceTimersByTimeAsync(20_000)
    expect(of('conflict_notify')).toHaveLength(n)
  })

  it('止めた端末が居なくなったら、止めは外れる', async () => {
    await enter('guest')
    last()._recv({ type: 'conflict_lock', ingredients: ['卵'] })
    await vi.advanceTimersByTimeAsync(12_000)
    expect(sync.lockedIngredients.size).toBe(1)
    await vi.advanceTimersByTimeAsync(16_000)
    expect(sync.lockedIngredients.size).toBe(0)
  })
})

describe('まとめ役', () => {
  const notify = { type: 'conflict_notify', ingredient: '卵', fromName: '鈴木', guestQty: 3, hostQty: 5 }
  it('知らせ直しでカードもトーストも増えない。解決した直後の行き違いでは出直さず、まだ要るなら後で出る', async () => {
    let queue = []; const toasts = []
    sync.setConflictQueueCallback(q => { queue = q })
    sync.setConflictNotifyCallback(item => toasts.push(item))
    await enter('host')
    last()._recv(notify); last()._recv(notify)
    expect(queue).toHaveLength(1)
    expect(toasts).toEqual(['卵'])
    sync.dismissConflict('卵')
    last()._recv(notify)
    expect(queue).toEqual([])
    await vi.advanceTimersByTimeAsync(11_000)
    last()._recv(notify)
    expect(queue).toHaveLength(1)
  })

  it('ほかの端末の値で決まったら、古い数のカードを片付ける', async () => {
    let queue = []
    sync.setConflictQueueCallback(q => { queue = q })
    await enter('host')
    last()._recv(notify)
    theirs('卵', 8, 5)
    expect(queue).toEqual([])
    expect(of('conflict_lock').at(-1).ingredients).toEqual([])
  })
})

describe('見ていない間に、ほかの人が未入力へ戻した品目', () => {
  const log = (at) => [{ id: 'a1', ingredient: '卵', action: 'new', timestamp: at - 1 }, { id: 'a2', ingredient: '卵', action: 'remove', timestamp: at }]
  it('手元からも外す', async () => {
    await enter('guest', { inventory: { 卵: { qty: 3, unit: '', rev: 1, updatedAt: Date.now() } } })
    await back({ rev: 2, auditLog: log(Date.now() + 500) })
    expect(shown['卵']).toBeUndefined()
  })
  it('消された後に手元で入れた数と、操作ログに無い品目は残す', async () => {
    await enter('guest', { inventory: { なす: { qty: 2, unit: '', rev: 1, updatedAt: Date.now() } } })
    const at = Date.now()
    await vi.advanceTimersByTimeAsync(1000)
    mine('卵', 4)
    await back({ rev: 2, auditLog: log(at) })
    expect(shown['卵'].qty).toBe(4)
    expect(shown['なす'].qty).toBe(2)
  })
})
