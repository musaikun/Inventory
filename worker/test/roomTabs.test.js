// 同じ端末の2つのタブがルームに同時につながる（互いを切らない・参加者は1人・相手のタブにも届く）
import { describe, it, expect } from 'vitest'
import { RoomDO } from '../src/RoomDO.js'
import { makeState } from './doState.js'
import { MAX_TABS_PER_DEVICE, ROOM_TAB_STALE_MS } from '../src/constants.js'

function makeWs(attachment) {
  const sent = [], closed = []
  let att = attachment ? { ...attachment } : null
  return {
    deserializeAttachment: () => att, serializeAttachment: (v) => { att = v },
    send: (d) => sent.push(JSON.parse(d)), close: (code, reason) => closed.push({ code, reason }),
    _sent: sent, _closed: closed, _att: () => att,
  }
}
const tab = (tabId, over = {}) => makeWs({ joined: true, deviceId: 'd1', ...(tabId ? { tabId } : {}), joinedAt: Date.now(), deviceName: '山田', actorId: 'd1', isHost: true, ...over })
const guest = () => makeWs({ joined: true, deviceId: 'g1', deviceName: '鈴木', actorId: 'g1', isHost: false, joinedAt: 0 })
function room(list) {
  const state = makeState(list, { isActive: true, sessionId: 's1', hostToken: 'tok' })
  return { state, r: new RoomDO(state, {}) }
}
const join = (r, ws, tabId) => r._handleMessage(ws, { type: 'join', role: 'host', deviceId: 'd1', ...(tabId ? { tabId } : {}), deviceName: '山田', hostToken: 'tok' })
const recovered = [{ code: 1000, reason: 'Session recovered' }]

describe('同じ端末の2つのタブ', () => {
  it('別のタブは切らない。参加者は1人', async () => {
    const a = tab('A'), b = makeWs()
    await join(room([a, b]).r, b, 'B')
    expect(a._closed).toEqual([])
    expect(b._sent[0].type).toBe('joined')
    expect(b._sent[0].participants).toHaveLength(1)
  })

  it('同じタブのつなぎ直しと、タブの印を送らない古い画面は、前の接続を閉じる', async () => {
    for (const [was, now] of [['A', 'A'], ['A', undefined], [undefined, 'B']]) {
      const a = tab(was), b = makeWs()
      await join(room([a, b]).r, b, now)
      expect(a._closed).toEqual(recovered)
    }
  })

  it('片方のタブの入力が、もう片方のタブと他の人へタブの印つきで届く', async () => {
    const a = tab('A'), b = tab('B'), g = guest()
    const { r } = room([a, b, g])
    await r._handleMessage(a, { type: 'update', ingredient: 'トマト', qty: 3, unit: '個', enteredBy: '山田' })
    for (const w of [b, g]) expect(w._sent.find(m => m.type === 'update')).toMatchObject({ ingredient: 'トマト', qty: 3, fromDeviceId: 'd1', fromTabId: 'A' })
    expect(a._sent.some(m => m.type === 'update')).toBe(false)
    await r._handleMessage(b, { type: 'order_update', ingredient: 'トマト', orderQty: 2, unit: '個', lot: 1, enteredBy: '山田' })
    expect(a._sent.find(m => m.type === 'order_update')).toMatchObject({ orderQty: 2, fromTabId: 'B' })
  })

  it('済み・取り消し・名前は端末のもの。どちらのタブからでも揃う', async () => {
    const a = tab('A'), b = tab('B')
    const { r } = room([a, b])
    await r._handleMessage(a, { type: 'done' })
    expect(r._getParticipants()).toMatchObject([{ isDone: true }])
    await r._handleMessage(b, { type: 'undone' })
    expect(r._getParticipants()).toMatchObject([{ isDone: false }])
    await r._handleMessage(b, { type: 'rename', deviceName: '佐藤' })
    expect([a, b].map(w => w._att().deviceName)).toEqual(['佐藤', '佐藤'])
  })

  it('片方のタブが退出しても、もう片方は参加したまま。ping の途絶えた接続だけなら残らない', async () => {
    const a = tab('A'), b = tab('B')
    const live = room([a, b])
    await live.r._handleMessage(a, { type: 'leave' })
    expect(live.r._getParticipants()).toHaveLength(1)

    const c = tab('C'), dead = tab('D', { joinedAt: Date.now() - ROOM_TAB_STALE_MS - 1 })
    const gone = room([c, dead])
    await gone.r._handleMessage(c, { type: 'leave' })
    expect(gone.r._getParticipants()).toEqual([])
    expect(dead._closed).toHaveLength(1)
  })

  it('ping に答えている接続は、入ってから長くても閉じない', async () => {
    const old = tab('A', { joinedAt: Date.now() - ROOM_TAB_STALE_MS - 1 }), b = makeWs()
    const { r, state } = room([old, b])
    state.getWebSocketAutoResponseTimestamp = () => new Date()
    await join(r, b, 'B')
    expect(old._closed).toEqual([])
  })

  it('1台のタブの上限を超えたら新しい方を断り、つながっているタブは切らない', async () => {
    const tabs = Array.from({ length: MAX_TABS_PER_DEVICE }, (_, i) => tab(`T${i}`)), late = makeWs()
    await join(room([...tabs, late]).r, late, 'late')
    expect(late._sent[0]).toMatchObject({ type: 'error', code: 'room_full' })
    expect(tabs.every(t => t._closed.length === 0)).toBe(true)
  })
})
