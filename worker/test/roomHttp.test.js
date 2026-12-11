// ルームの HTTP の口（解散・状態）と、接続が切れたときの知らせ（RoomDO.fetch・webSocketClose）。
// 解散はホストの鍵が合うときだけ。状態は一覧に出す数と最近の変更だけを返す。
import { describe, it, expect } from 'vitest'
import { RoomDO } from '../src/RoomDO.js'
import { makeState } from './doState.js'

function makeWs(attachment) {
  const sent = [], closed = []
  let att = attachment ? { ...attachment } : null
  return {
    deserializeAttachment: () => att, serializeAttachment: (v) => { att = v },
    send: (d) => sent.push(JSON.parse(d)), close: (code, reason) => closed.push({ code, reason }),
    _sent: sent, _closed: closed,
  }
}
const hostWs = () => makeWs({ joined: true, deviceId: 'h1', deviceName: 'オーナー', actorId: 'owner', isHost: true })
const guestWs = () => makeWs({ joined: true, deviceId: 'g1', deviceName: '山田', actorId: 'g1', isHost: false, isDone: true })
function room(wsList, initial = {}) {
  const state = makeState(wsList, initial)
  state.storage.deleteAll = async () => state._store.clear()
  return { state, room: new RoomDO(state, {}) }
}
const post = (path, body) => new Request(`https://do${path}`, { method: 'POST', body: body === undefined ? 'x' : JSON.stringify(body) })

describe('HTTP の解散', () => {
  it('ルームが無ければ成功（もう無い）。鍵が違えば 403 で何も消さない', async () => {
    const empty = room([])
    expect(await (await empty.room.fetch(post('/room/ABCD/dissolve', {}))).json()).toEqual({ ok: true, alreadyGone: true })

    const { state, room: r } = room([], { hostToken: 'tok', inventory: { a: {} } })
    const res = await r.fetch(post('/room/ABCD/dissolve', { hostToken: 'ちがう' }))
    expect(res.status).toBe(403)
    expect(state._store.get('inventory')).toBeTruthy()
    const bad = await r.fetch(post('/room/ABCD/dissolve'))   // 本文が JSON でなくても落ちない
    expect(bad.status).toBe(403)
  })

  it('鍵が合えば全員へ知らせて閉じ、ルームを消す', async () => {
    const h = hostWs(), g = guestWs()
    const { state, room: r } = room([h, g], { hostToken: 'tok', inventory: { a: {} } })
    const res = await r.fetch(post('/room/abcd/dissolve', { hostToken: 'tok' }))
    expect(await res.json()).toEqual({ ok: true })
    expect(g._sent).toEqual([{ type: 'dissolved' }])
    expect(g._closed).toEqual([{ code: 1000, reason: 'Room dissolved' }])
    expect(state._store.size).toBe(0)
  })
})

describe('HTTP の状態', () => {
  it('数・参加者・最近の変更（新しい順・6件まで）を返す。パスの店舗コードを覚える', async () => {
    const h = hostWs(), g = guestWs()
    const entries = Array.from({ length: 8 }, (_, i) => ({ id: `e${i}`, timestamp: i, ingredient: `品${i}`, totalQty: i, action: 'update', enteredBy: '山田' }))
    const { state, room: r } = room([h, g], {
      isActive: true, sessionId: 's1', hostToken: 'tok',
      inventory: { a: {}, b: {} }, orders: { a: {} }, config: { order: ['a', 'b', 'c'] },
      'audit:000000': entries,
    })
    const body = await (await r.fetch(new Request('https://do/room/abcd/status'))).json()
    expect(state._store.get('shopCode')).toBe('ABCD')
    expect(body).toMatchObject({ sessionId: 's1', isActive: true, itemCount: 2, orderItemCount: 1, totalItems: 3, clientCount: 2, roomExists: true })
    expect(body.participants).toEqual([{ name: 'オーナー', isHost: true, isDone: false }, { name: '山田', isHost: false, isDone: true }])
    expect(body.recent.map((e) => e.id)).toEqual(['e7', 'e6', 'e5', 'e4', 'e3', 'e2'])
    expect(body.recent[0]).toEqual({ id: 'e7', at: 7, item: '品7', qty: 7, unit: '', delta: null, action: 'update', by: '山田' })
  })

  it('何も無いルームは「無い」と答える', async () => {
    const { room: r } = room([])
    const body = await (await r.fetch(new Request('https://do/room/ABCD/status'))).json()
    expect(body).toMatchObject({ itemCount: 0, totalItems: null, clientCount: 0, roomExists: false, recent: [] })
  })

  it('WebSocket でも解散・状態でもない要求は 426', async () => {
    const { room: r } = room([])
    expect((await r.fetch(new Request('https://do/room/ABCD/ws'))).status).toBe(426)
  })
})

describe('接続が切れたとき', () => {
  it('参加中の人が切れたら残りの人へ参加者を知らせる。退出済み・未参加なら知らせない', async () => {
    const h = hostWs(), g = guestWs()
    const { room: r } = room([h, g])
    await r.webSocketClose(g, 1001, 'gone')
    expect(h._sent.at(-1)).toMatchObject({ type: 'participants' })

    const left = makeWs({ leftCleanly: true })
    const n = h._sent.length
    await r.webSocketClose(left, 1000, '')
    await r.webSocketClose(makeWs(null), 1000, '')
    expect(h._sent).toHaveLength(n)
  })
})
