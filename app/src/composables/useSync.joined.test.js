// 参加・つながり直し（joined）の処理（REF-001 で TS へ移す前に今の動きを留めた）。
// 初回のゲストはルームに揃える・ホストの新規接続は手元を正とする・つながり直しは品目ごとに重ね合わせる。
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

const base = { type: 'joined', inventory: {}, participants: [], messages: [], auditLog: [], isSessionActive: true, sessionId: 's1' }
const sentOf = (ws, type) => ws.sent.map(s => JSON.parse(s)).filter(m => m.type === type)

function hooks() {
  const h = { cleared: 0, items: [], orders: [], notes: [], config: [], reset: 0, flags: [], conflicts: [], queue: [] }
  sync.setClearInventoryCallback(() => { h.cleared++ })
  sync.setInventoryCallbacks((...a) => h.items.push(a), () => {})
  sync.setOrdersSnapshotCallback(o => h.orders.push(o))
  sync.setNoteCallbacks(() => {}, n => h.notes.push(n))
  sync.setConfigCallback(c => h.config.push(c))
  sync.setResetConfigCallback(() => { h.reset++ })
  sync.setRecountFlagCallback((...a) => h.flags.push(a))
  sync.setConflictNotifyCallback((...a) => h.conflicts.push(a))
  sync.setConflictQueueCallback(q => h.queue.push(q))
  return h
}

async function connect(asHost, payload) {
  const s = sync.useSync()
  const p = asHost ? s.createRoom() : s.joinRoom('ROOMBB')
  const ws = MockWebSocket.instances.at(-1)
  ws._open()
  ws._recv({ ...base, ...payload })
  await p
  return { ws, s }
}

// 切れて、1.5秒後の再接続でつながる
function reconnect(ws1) {
  ws1.close()
  vi.advanceTimersByTime(1600)
  const ws2 = MockWebSocket.instances.at(-1)
  ws2._open()
  return ws2
}

describe('初回のゲスト参加', () => {
  it('手元を捨ててルームの在庫・発注・備考・品目リスト・数え直しの印・チャット・変更履歴に揃える', async () => {
    const h = hooks()
    sync.registerRecountFlagsGetter(() => ({ 手元だけ: { by: 'x' }, なす: { by: 'x' } }))
    const { s } = await connect(false, {
      inventory: { なす: { qty: 2, unit: '本', enteredBy: '鈴木', updatedAt: 5 } },
      orders: { なす: 3 },
      notes: { なす: { text: 'メモ', at: 1 } },
      config: { order: ['なす'] },
      recountFlags: { なす: { by: '佐藤', at: 9 } },
      messages: [{ id: 'm1', text: 'やあ' }],
      auditLog: [{ id: 'a1', timestamp: 1 }],
      guestsClosed: true,
      actorId: 'act-1',
      hostToken: 'tok-guest',
    })
    expect(h.cleared).toBe(1)
    expect(h.items).toEqual([['なす', 2, '本', '鈴木', 5]])
    expect(h.orders).toEqual([{ なす: 3 }])
    expect(h.notes).toEqual([{ なす: { text: 'メモ', at: 1 } }])
    expect(h.config).toEqual([{ order: ['なす'] }])
    expect(h.reset).toBe(0)
    expect(h.flags).toEqual([['手元だけ', false], ['なす', true, '佐藤', 9]])
    expect(s.messages.map(m => m.id)).toEqual(['m1'])
    expect(s.auditLog.map(e => e.id)).toEqual(['a1'])
    expect(s.state.guestsClosed).toBe(true)
    expect(s.state.actorId).toBe('act-1')
    expect(s.state.isSessionActive).toBe(true)
    expect(s.state.sessionId).toBe('s1')
    expect(localStorage.getItem('_host_token_ROOMAA')).toBe('tok-guest')
  })

  it('ルームに品目リストが無ければ手元の品目リストを戻す。無い値は既定に倒す', async () => {
    const h = hooks()
    const { s } = await connect(false, { config: { order: [] }, isSessionActive: undefined, sessionId: undefined, actorId: '' })
    expect(h.config).toEqual([])
    expect(h.reset).toBe(1)
    expect(s.state.isSessionActive).toBe(false)
    expect(s.state.sessionId).toBe(null)
    expect(s.state.actorId).toBe(null)
  })
})

describe('ホストの新規接続', () => {
  it('期待するセッションが無ければ、ルームの在庫・発注・備考・変更履歴を当てない（手元を正とする）', async () => {
    const h = hooks()
    const { s } = await connect(true, {
      inventory: { なす: { qty: 2 } }, orders: { なす: 3 }, notes: {}, auditLog: [{ id: 'a1', timestamp: 1 }], hostToken: 'tok-1',
    })
    expect(h.cleared).toBe(0)
    expect(h.items).toEqual([])
    expect(h.orders).toEqual([])
    expect(h.notes).toEqual([])
    expect(s.auditLog).toEqual([])
    expect(h.config).toEqual([])
    expect(localStorage.getItem('_host_token_ROOMAA')).toBe('tok-1')
  })

  it('同じセッションへ戻るときだけ当てる。期待は1回で使い切る', async () => {
    const h = hooks()
    sync.setExpectedSessionId('s1')
    const { ws } = await connect(true, { inventory: { なす: { qty: 2 } } })
    expect(h.items).toEqual([['なす', 2, '', '', undefined]])
    ws._recv({ ...base, inventory: { なす: { qty: 7 } } })
    expect(h.items).toHaveLength(1)
  })

  it('違うセッションなら当てない', async () => {
    const h = hooks()
    sync.setExpectedSessionId('s0')
    await connect(true, { inventory: { なす: { qty: 2 } } })
    expect(h.items).toEqual([])
  })
})

describe('つながり直し', () => {
  it('ゲスト: 手元を捨てず、手元にしか無い新しい備考を送り直す。終わったら初回の扱いに戻る', async () => {
    const h = hooks()
    const notes = {}
    sync.registerNotesGetter(() => notes)
    const { ws } = await connect(false, {})
    expect(h.cleared).toBe(1)
    notes['なす'] = { text: '新しい', at: Date.now() + 10_000 }
    notes['きゅうり'] = { text: '古い', at: 1 }
    const ws2 = reconnect(ws)
    ws2._recv({ ...base, notes: { きゅうり: { text: 'ルーム', at: 2 } } })
    expect(h.cleared).toBe(1)
    expect(sentOf(ws2, 'note').map(m => [m.ingredient, m.text])).toEqual([['なす', '新しい']])
    // つながり直しが済んだので、次の joined は初回の扱い（手元を捨てる）
    ws2._recv(base)
    expect(h.cleared).toBe(2)
  })

  it('ホスト: 相手だけが変えた品目は当て、両方が変えた品目は競合にして知らせ、ゲストへ鍵を送る', async () => {
    const h = hooks()
    const local = {}
    sync.registerInventoryGetter(() => local)
    const before = Date.now() - 60_000
    const { ws } = await connect(true, {})
    local['なす'] = { qty: 1, unit: '', enteredBy: 'オーナー', updatedAt: before }
    ws.close()
    vi.advanceTimersByTime(500)
    local['きゅうり'] = { qty: 4, unit: '', enteredBy: 'オーナー', updatedAt: Date.now(), localEntry: true }
    vi.advanceTimersByTime(1100)
    const ws2 = MockWebSocket.instances.at(-1)
    ws2._open()
    ws2._recv({ ...base, inventory: {
      なす: { qty: 3, unit: '', enteredBy: '鈴木', updatedAt: Date.now(), rev: 1 },
      きゅうり: { qty: 6, unit: '', enteredBy: '佐藤', updatedAt: Date.now(), rev: 2 },
    } })
    expect(h.items).toEqual([['なす', 3, '', '鈴木', expect.any(Number)]])
    expect(h.conflicts).toEqual([['きゅうり', '佐藤']])
    expect(h.queue.at(-1)).toEqual([expect.objectContaining({ ingredient: 'きゅうり', remoteQty: 6, remoteBy: '佐藤' })])
    expect(sentOf(ws2, 'conflict_lock')).toEqual([expect.objectContaining({ ingredients: ['きゅうり'] })])
    expect(sentOf(ws2, 'conflict_notify')).toEqual([])
  })

  it('ゲスト: 両方が変えた品目は手元で止めてホストへ知らせる', async () => {
    hooks()
    const local = {}
    sync.registerInventoryGetter(() => local)
    const { ws } = await connect(false, {})
    ws.close()
    vi.advanceTimersByTime(500)
    local['なす'] = { qty: 4, unit: '', enteredBy: '鈴木', updatedAt: Date.now(), localEntry: true }
    vi.advanceTimersByTime(1100)
    const ws2 = MockWebSocket.instances.at(-1)
    ws2._open()
    ws2._recv({ ...base, inventory: { なす: { qty: 6, unit: '', enteredBy: 'オーナー', updatedAt: Date.now(), rev: 3 } } })
    expect(sync.lockedIngredients.has('なす')).toBe(true)
    expect(sentOf(ws2, 'conflict_notify')).toHaveLength(1)
    expect(sentOf(ws2, 'conflict_lock')).toEqual([])
  })

  it('joined の版から数える: 切れる前の版より古い品目は相手の変更とみなさず、手元を送り直す', async () => {
    hooks()
    const local = {}
    sync.registerInventoryGetter(() => local)
    const { ws } = await connect(false, { rev: 10 })
    ws.close()
    vi.advanceTimersByTime(500)
    local['なす'] = { qty: 4, unit: '', enteredBy: '鈴木', updatedAt: Date.now(), localEntry: true }
    vi.advanceTimersByTime(1100)
    const ws2 = MockWebSocket.instances.at(-1)
    ws2._open()
    // サーバーの時計は切断後に見えるが、版（5）は切れる前に見ていた版（10）より古い
    ws2._recv({ ...base, inventory: { なす: { qty: 6, unit: '', enteredBy: 'オーナー', updatedAt: Date.now() + 5_000, rev: 5 } } })
    expect(sentOf(ws2, 'update')).toEqual([expect.objectContaining({ ingredient: 'なす', qty: 4 })])
    expect(sentOf(ws2, 'conflict_notify')).toEqual([])
  })
})

describe('形の崩れた joined', () => {
  it('値が表でない品目だけ飛ばし、残りの参加の処理（状態・チャット）は続ける', async () => {
    const h = hooks()
    const { s } = await connect(false, { inventory: { なす: null, きゅうり: { qty: 1 } }, messages: [{ id: 'm1' }] })
    expect(h.items).toEqual([['きゅうり', 1, '', '', undefined]])
    expect(s.messages.map(m => m.id)).toEqual(['m1'])
    expect(s.state.sessionId).toBe('s1')
  })

  it('品目リストの並びが配列でなければ、ルームに品目リストが無い扱い', async () => {
    const h = hooks()
    await connect(false, { config: { order: 'なす' } })
    expect(h.config).toEqual([])
    expect(h.reset).toBe(1)
  })

  it('つながり直しで、数でない手元の数量は送り直さない', async () => {
    hooks()
    const local = {}
    sync.registerInventoryGetter(() => local)
    const { ws } = await connect(false, {})
    ws.close()
    vi.advanceTimersByTime(500)
    local['なす'] = { qty: '4', unit: '', updatedAt: Date.now(), localEntry: true }
    local['きゅうり'] = { qty: 4, unit: '', updatedAt: Date.now(), localEntry: true }
    vi.advanceTimersByTime(1100)
    const ws2 = MockWebSocket.instances.at(-1)
    ws2._open()
    ws2._recv(base)
    expect(sentOf(ws2, 'update').map(m => m.ingredient)).toEqual(['きゅうり'])
  })
})
