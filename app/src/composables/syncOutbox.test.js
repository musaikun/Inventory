// まだルームが受けたと返事していない変更（syncOutbox.ts・SYNC-006）。
// 新しい Worker（joined に applied が付く）と、反映前の古い Worker の両方で見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'

class MockWebSocket {
  static OPEN = 1
  static CLOSED = 3
  static instances = []
  constructor() { this.readyState = 0; this.sent = []; MockWebSocket.instances.push(this) }
  send(d) { this.sent.push(JSON.parse(d)) }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.onclose?.() }
  _open() { this.readyState = 1; this.onopen?.() }
  _recv(m) { this.onmessage?.({ data: JSON.stringify(m) }) }
  get changes() { return this.sent.filter(m => m.type === 'update' || m.type === 'remove') }
}

let sync, box, shown
const load = async () => {
  vi.resetModules()
  sync = await import('./useSync.js')
  box = await import('./syncOutbox.js')
  shown = {}
  sync.registerInventoryGetter(() => shown)
  sync.setInventoryCallbacks((item, qty, unit) => { shown[item] = { qty, unit } }, (item) => { delete shown[item] })
}
beforeEach(async () => {
  vi.useFakeTimers()
  MockWebSocket.instances = []
  vi.stubGlobal('WebSocket', MockWebSocket)
  vi.stubEnv('VITE_SYNC_WORKER_URL', 'https://sync.example.dev')
  localStorage.clear()
  localStorage.setItem('_shop_code', 'ROOMAA')
  await load()
})
const last = () => MockWebSocket.instances.at(-1)
const joined = (more = {}) => ({ type: 'joined', inventory: {}, sessionId: 's1', isSessionActive: true, rev: 1, applied: [], ...more })
const NEW = {}, OLD = { applied: undefined }
async function enter(more) {
  const p = sync.useSync().joinRoom('ROOMBB', 's1')
  last()._open(); last()._recv(joined(more))
  await p
}
const put = (item, qty) => { shown[item] = { qty, unit: '' }; sync.broadcastUpdate(item, qty, '', '鈴木') }

describe('返事が来るまで持つ', () => {
  it('id を付けて送り、返事が無ければ送り直し、返事が来たらやめる', async () => {
    await enter(NEW)
    put('卵', 3)
    const [first] = last().changes
    expect(first).toMatchObject({ type: 'update', ingredient: '卵', qty: 3, id: expect.any(String) })
    last()._recv({ type: 'pong' })
    await vi.advanceTimersByTimeAsync(8000)
    expect(last().changes.length).toBeGreaterThan(1)
    expect(new Set(last().changes.map(m => m.id)).size).toBe(1)
    const n = last().changes.length
    last()._recv({ type: 'rev', rev: 2, id: first.id })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(last().changes).toHaveLength(n)
    expect(MockWebSocket.instances).toHaveLength(1)
  })

  it('送っても何も届かなければ、切れたと知らされる前につなぎ直して送る', async () => {
    await enter(NEW)
    put('卵', 3)
    await vi.advanceTimersByTimeAsync(17_000)
    expect(MockWebSocket.instances).toHaveLength(2)
    last()._open(); last()._recv(joined())
    expect(last().changes).toMatchObject([{ ingredient: '卵', qty: 3 }])
  })

  it('受けていたのに返事だけ届かなかった分は、送らずにルームの値へ揃える', async () => {
    await enter(NEW)
    put('卵', 3)
    const { id } = last().changes[0]
    last().close()
    await vi.advanceTimersByTimeAsync(1600)
    last()._open(); last()._recv(joined({ rev: 3, applied: [[id, 2]], inventory: { 卵: { qty: 8, unit: '', rev: 3 } } }))
    expect(last().changes).toEqual([])
    expect(shown['卵'].qty).toBe(8)
  })

  it('別の棚卸になっていたら、前の分は送らない', async () => {
    await enter(NEW)
    last().close()
    put('卵', 3)
    await vi.advanceTimersByTimeAsync(1600)
    last()._open(); last()._recv(joined({ sessionId: 's2' }))
    expect(last().changes).toEqual([])
  })
})

for (const [name, worker] of [['新しい Worker', NEW], ['古い Worker', OLD]]) {
  describe(`${name}でも`, () => {
    it('圏外で直して再読み込みしても、つながったら送る', async () => {
      await enter({ ...worker, inventory: { 卵: { qty: 1, unit: '', rev: 1 } } })
      last().close()
      put('卵', 5)
      await load()   // 再読み込み
      sync.resumeGuest(sync.getSavedGuestSession()).catch(() => {})
      last()._open(); last()._recv(joined({ ...worker, inventory: { 卵: { qty: 1, unit: '', rev: 1 } } }))
      expect(last().changes).toMatchObject([{ ingredient: '卵', qty: 5 }])
      expect(shown['卵'].qty).toBe(5)
    })

    it('続けて60件入れても、制限に当たらない速さで全部送る', async () => {
      await enter(worker)
      for (let i = 0; i < 60; i++) put(`品${i}`, i)
      const max = worker === OLD ? 12 : 50
      expect(last().changes).toHaveLength(max)
      for (let i = 0; i < 6; i++) {
        for (const m of last().changes) if (m.id) last()._recv({ type: 'rev', rev: 2, id: m.id })
        await vi.advanceTimersByTimeAsync(2300)
      }
      expect(new Set(last().changes.map(m => m.ingredient)).size).toBe(60)
      expect(box.unsentChanges()).toEqual([])
    })
  })
}

it('古い Worker には id を付けず、1回だけ送る', async () => {
  await enter(OLD)
  put('卵', 3)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(last().changes).toEqual([{ type: 'update', ingredient: '卵', qty: 3, unit: '', enteredBy: '鈴木', isAdd: false }])
})
