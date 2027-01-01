// 品目ごとのメッセージの処理（REF-001 で syncItemMsgs.ts へ移す前に今の動きを留めた）。
// 自分が送った分は当てない・未入力の品目は「相手が変えた」と知らせて当てる・取り消し・発注・備考・印・申請。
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
let deviceId, TAB_ID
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
  ;({ TAB_ID } = await import('../utils/tabId.js'))
})

async function join() {
  const p = sync.useSync().joinRoom('ROOMBB')
  const ws = MockWebSocket.instances.at(-1)
  ws._open()
  ws._recv({ type: 'joined', inventory: {}, participants: [], messages: [], auditLog: [], isSessionActive: true, sessionId: 's1' })
  await p
  return ws
}

function record() {
  const calls = []
  const rec = name => (...a) => calls.push([name, ...a])
  sync.setInventoryCallbacks(rec('item'), rec('itemRemove'))
  sync.setRemoteUpdateCallback(rec('remote'))
  sync.setOrderCallbacks(rec('order'), rec('orderRemove'))
  sync.setNoteCallbacks(rec('note'), () => {})
  sync.setRecountFlagCallback(rec('flag'))
  return calls
}

describe('品目ごとのメッセージ', () => {
  it('自分が送った在庫・取り消し・発注・備考・印は当てない', async () => {
    const calls = record()
    const ws = await join()
    const me = { fromDeviceId: deviceId }
    ws._recv({ type: 'update', ingredient: 'なす', qty: 1, ...me })
    ws._recv({ type: 'remove', ingredient: 'なす', ...me })
    ws._recv({ type: 'order_update', ingredient: 'なす', orderQty: 1, ...me })
    ws._recv({ type: 'order_remove', ingredient: 'なす', ...me })
    ws._recv({ type: 'note', ingredient: 'なす', text: 'x', ...me })
    ws._recv({ type: 'recount_flag', ingredient: 'なす', on: true, ...me })
    expect(calls).toEqual([])
  })

  it('自分が未入力の品目は「相手が変えた」と知らせてから当てる', async () => {
    const calls = record()
    const ws = await join()
    ws._recv({ type: 'update', ingredient: 'なす', qty: 3, unit: '本', enteredBy: '鈴木', fromDeviceId: 'g1', at: 1000 })
    expect(calls).toEqual([['remote', 'なす', 3, '本', '鈴木'], ['item', 'なす', 3, '本', '鈴木', 1000]])
  })

  it('取り消しは「相手が消した」と知らせてから消す', async () => {
    const calls = record()
    const ws = await join()
    ws._recv({ type: 'remove', ingredient: 'なす', fromDeviceId: 'g1', at: 1000 })
    expect(calls).toEqual([['remote', 'なす', null, '', ''], ['itemRemove', 'なす', 1000]])
  })

  it('同じ端末の別のタブの分は、知らせずに当てる。自分のタブの分は当てない', async () => {
    const calls = record()
    const ws = await join()
    ws._recv({ type: 'update', ingredient: 'なす', qty: 3, unit: '本', enteredBy: '私', fromDeviceId: deviceId, fromTabId: 'other', at: 1000 })
    ws._recv({ type: 'remove', ingredient: 'なす', fromDeviceId: deviceId, fromTabId: 'other', at: 1001 })
    ws._recv({ type: 'order_remove', ingredient: 'なす', fromDeviceId: deviceId, fromTabId: 'other' })
    expect(calls.map(c => c[0])).toEqual(['item', 'itemRemove', 'orderRemove'])
    expect(calls[0]).toEqual(['item', 'なす', 3, '本', '私', 1000])
    calls.length = 0
    ws._recv({ type: 'update', ingredient: 'なす', qty: 3, unit: '本', enteredBy: '私', fromDeviceId: deviceId, fromTabId: TAB_ID, at: 1000 })
    expect(calls).toEqual([])
  })

  it('発注・発注の取り消し・備考・印の欠けた値を埋めて渡す', async () => {
    const calls = record()
    const ws = await join()
    ws._recv({ type: 'order_update', ingredient: 'なす', orderQty: 2, fromDeviceId: 'g1' })
    ws._recv({ type: 'order_update', ingredient: 'トマト', orderQty: 12, unit: 'ケース', lot: 6, enteredBy: '鈴木', fromDeviceId: 'g1' })
    ws._recv({ type: 'order_remove', ingredient: 'なす', fromDeviceId: 'g1' })
    ws._recv({ type: 'note', ingredient: 'なす', at: 5, fromDeviceId: 'g1' })
    ws._recv({ type: 'recount_flag', ingredient: 'なす', on: false, at: 6, fromDeviceId: 'g1' })
    expect(calls).toEqual([
      ['order', 'なす', 2, '', 1, ''],
      ['order', 'トマト', 12, 'ケース', 6, '鈴木'],
      ['orderRemove', 'なす'],
      ['note', 'なす', '', '', 5],
      ['flag', 'なす', false, '', 6],
    ])
  })

  it('品目の追加申請は欠けた値を空で埋めて積み、知らせる。返事は承認を真偽にして渡す', async () => {
    const reqs = []
    const res = []
    sync.setItemAddRequestCallback(r => reqs.push(r))
    sync.setItemAddResponseCallback((...a) => res.push(a))
    const ws = await join()
    ws._recv({ type: 'item_add_request', requestId: 'r1', name: 'ピーマン', fromDeviceId: 'g1' })
    ws._recv({ type: 'item_add_response', requestId: 'r1', approved: 'yes', name: 'ピーマン' })
    ws._recv({ type: 'item_add_response', requestId: 'r2', reason: 'dup' })
    const want = { requestId: 'r1', name: 'ピーマン', unit: '', code: '', fromDeviceName: '', fromDeviceId: 'g1' }
    expect(reqs).toEqual([want])
    expect(sync.pendingItemRequests).toEqual([want])
    expect(res).toEqual([['r1', true, 'ピーマン', ''], ['r2', false, '', 'dup']])
  })

  it('ホストはゲストからの競合の知らせで、欠けた数を 0・単位を空にして積む', async () => {
    const queues = []
    sync.setConflictQueueCallback(q => queues.push(q))
    const p = sync.useSync().createRoom()
    const ws = MockWebSocket.instances.at(-1)
    ws._open()
    ws._recv({ type: 'joined', inventory: {}, participants: [], messages: [], auditLog: [], isSessionActive: true, sessionId: 's1' })
    await p
    ws._recv({ type: 'conflict_notify', ingredient: 'なす', fromName: '鈴木' })
    expect(queues.at(-1)).toEqual([{ ingredient: 'なす', remoteQty: 0, remoteUnit: '', remoteBy: '鈴木', local: { qty: 0, unit: '' } }])
  })
})

describe('在庫の更新・取り消しで知った版を、つながり直したときに使う（SYNC-005）', () => {
  for (const viaType of ['update', 'remove']) {
    it(`${viaType} の版`, async () => {
      const local = {}
      sync.registerInventoryGetter(() => local)
      const p = sync.useSync().joinRoom('ROOMBB')
      const ws1 = MockWebSocket.instances.at(-1)
      ws1._open()
      ws1._recv({ type: 'joined', inventory: {}, participants: [], messages: [], auditLog: [], isSessionActive: true, sessionId: 's1', rev: 1 })
      await p
      // 別の品目の変更で版 5 まで進んだと知る
      if (viaType === 'update') ws1._recv({ type: 'update', ingredient: 'トマト', qty: 1, fromDeviceId: 'g1', rev: 5 })
      else ws1._recv({ type: 'remove', ingredient: 'トマト', fromDeviceId: 'g1', rev: 5 })
      ws1.close()
      vi.advanceTimersByTime(500)
      local['なす'] = { qty: 4, unit: '', enteredBy: '鈴木', updatedAt: Date.now(), localEntry: true }
      vi.advanceTimersByTime(1100)
      const ws2 = MockWebSocket.instances.at(-1)
      ws2._open()
      ws2._recv({ type: 'joined', inventory: { なす: { qty: 2, unit: '', rev: 4, updatedAt: Date.now() + 60_000 } }, participants: [], messages: [], auditLog: [], isSessionActive: true, sessionId: 's1', rev: 5 })
      const sent = ws2.sent.map(x => JSON.parse(x))
      expect(sent.filter(m => m.type === 'conflict_notify')).toEqual([])
      expect(sent.filter(m => m.type === 'update').map(m => [m.ingredient, m.qty])).toEqual([['なす', 4]])
    })
  }
})

