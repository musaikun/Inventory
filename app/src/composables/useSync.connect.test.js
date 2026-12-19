// ルームへの接続（REF-001 で TS へ移す前に今の動きを留めた）。
// 参加の名乗り・URL 未設定・打ち切り・ホストの待ち・生存確認・古いソケット・エラーの文言・つなぎ直しの間隔と諦め。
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
async function load(url = 'https://sync.example.dev') {
  vi.stubEnv('VITE_SYNC_WORKER_URL', url)
  vi.resetModules()
  sync = await import('./useSync.js')
}
beforeEach(async () => {
  vi.useFakeTimers()
  MockWebSocket.instances = []
  vi.stubGlobal('WebSocket', MockWebSocket)
  localStorage.clear()
  localStorage.setItem('_shop_code', 'ROOMAA')
  await load()
})

const joined = { type: 'joined', inventory: {}, participants: [], messages: [], auditLog: [], isSessionActive: true, sessionId: 's1' }
const sentOf = (ws, type) => ws.sent.map(s => JSON.parse(s)).filter(m => m.type === type)
const last = () => MockWebSocket.instances.at(-1)

async function guest() {
  const s = sync.useSync()
  const p = s.joinRoom('ROOMBB')
  const ws = last()
  ws._open()
  ws._recv(joined)
  await p
  return { ws, s }
}

describe('参加の名乗り', () => {
  it('ホストはまとめ役の鍵と認証の鍵を添える', async () => {
    localStorage.setItem('_host_token_ROOMAA', 'tok-h')
    localStorage.setItem('_auth_token', 'auth-1')
    const s = sync.useSync()
    s.createRoom()
    const ws = last()
    ws._open()
    expect(sentOf(ws, 'join')).toEqual([expect.objectContaining({ role: 'host', hostToken: 'tok-h', authToken: 'auth-1' })])
    expect(sentOf(ws, 'join')[0]).not.toHaveProperty('joinSessionId')
  })

  it('ゲストは招待のセッションを添え、鍵は添えない', async () => {
    localStorage.setItem('_auth_token', 'auth-1')
    const s = sync.useSync()
    s.joinRoom('ROOMBB', 'sess-9')
    const ws = last()
    ws._open()
    const [join] = sentOf(ws, 'join')
    expect(join).toEqual(expect.objectContaining({ role: 'guest', joinSessionId: 'sess-9' }))
    expect(join).not.toHaveProperty('authToken')
  })

  it('つながったらエラーの表示を消す', async () => {
    const s = sync.useSync()
    s.joinRoom('ROOMBB')
    s.state.error = '前のエラー'
    last()._open()
    expect(s.state.error).toBe(null)
  })
})

describe('つながらないとき', () => {
  it('サーバーの URL が無ければソケットを作らずに断る', async () => {
    await load('')
    const s = sync.useSync()
    await expect(s.joinRoom('ROOMBB')).rejects.toThrow('no worker url')
    expect(MockWebSocket.instances).toHaveLength(0)
    expect(s.state.error).toContain('VITE_SYNC_WORKER_URL')
  })

  it('10秒つながらなければ打ち切る', async () => {
    const s = sync.useSync()
    const p = s.joinRoom('ROOMBB')
    const caught = p.catch(e => e.message)
    vi.advanceTimersByTime(10_000)
    expect(await caught).toBe('接続タイムアウト（10秒）')
  })

  it('初回の接続のエラーは表示して待機に戻す', async () => {
    const s = sync.useSync()
    const p = s.joinRoom('ROOMBB').catch(e => e.message)
    last().onerror()
    expect(await p).toBe('WebSocket error')
    expect(s.state.error).toBe('サーバーへの接続に失敗しました')
    expect(s.state.mode).toBe('idle')
  })

  it('ルームが参加前に断ったら、その理由を出す', async () => {
    const s = sync.useSync()
    const p = s.joinRoom('ROOMBB').catch(e => e.message)
    const ws = last()
    ws._open()
    ws._recv({ type: 'error', code: 'room_full' })
    expect(await p).toBe('満員です（上限20名）')
    expect(s.state.error).toBe('満員です（上限20名）')
  })
})

describe('つながったあと', () => {
  it('ホストは joined が来なくても3秒で参加できたことにする', async () => {
    const s = sync.useSync()
    let done = false
    s.createRoom().then(() => { done = true })
    last()._open()
    await vi.advanceTimersByTimeAsync(2_900)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(done).toBe(true)
  })

  it('ゲストは joined のあと生存確認を送る', async () => {
    const { ws } = await guest()
    vi.advanceTimersByTime(25_000)
    expect(sentOf(ws, 'ping')).toHaveLength(1)
  })

  it('入れ替わった古いソケットに届いたメッセージは当てない', async () => {
    const applied = []
    sync.setInventoryCallbacks((name, qty) => applied.push([name, qty]), () => {})
    const { ws } = await guest()
    ws.close()
    vi.advanceTimersByTime(1_600)
    const ws2 = last()
    ws2._open()
    ws2._recv(joined)
    ws._recv({ type: 'update', ingredient: 'なす', qty: 9, unit: '', enteredBy: '鈴木', fromDeviceId: 'g1' })
    expect(applied).toEqual([])
  })
})

describe('つなぎ直し', () => {
  it('失敗のたびに間を延ばし、つながったら最初の間に戻す', async () => {
    const { ws } = await guest()
    ws.close()
    vi.advanceTimersByTime(1_600)
    expect(MockWebSocket.instances).toHaveLength(2)
    last().close()                     // 1回目は失敗
    vi.advanceTimersByTime(1_600)
    expect(MockWebSocket.instances).toHaveLength(2)   // 次は 3 秒後
    vi.advanceTimersByTime(1_500)
    expect(MockWebSocket.instances).toHaveLength(3)
    const ws3 = last()
    ws3._open()
    ws3._recv(joined)
    ws3.close()
    vi.advanceTimersByTime(1_600)
    expect(MockWebSocket.instances).toHaveLength(4)   // 1.5 秒に戻った
  })

  it('つなぎ直し中のエラーでは待機に戻さず、続けて試す', async () => {
    const { ws, s } = await guest()
    ws.close()
    vi.advanceTimersByTime(1_600)
    last().onerror()
    expect(s.state.mode).toBe('joining')
    expect(s.state.error).not.toBe('サーバーへの接続に失敗しました')
  })

  it('5回失敗したら諦めて知らせる', async () => {
    const { ws, s } = await guest()
    ws.close()
    for (const delay of [1_500, 3_000, 6_000, 12_000, 30_000]) {
      vi.advanceTimersByTime(delay + 100)
      last().close()
    }
    expect(s.state.error).toBe('再接続に失敗しました。ネットワーク環境を確認してください。')
    vi.advanceTimersByTime(60_000)
    expect(MockWebSocket.instances).toHaveLength(6)
  })
  it('つなぎ直しを待つ間に自分でつなぎ直したら、待っていた分は捨てる', async () => {
    const { ws, s } = await guest()
    ws.close()
    const p = s.joinRoom('ROOMBB')
    expect(MockWebSocket.instances).toHaveLength(2)
    last()._open()
    last()._recv(joined)
    await p
    vi.advanceTimersByTime(1_600)
    expect(MockWebSocket.instances).toHaveLength(2)
  })
})
