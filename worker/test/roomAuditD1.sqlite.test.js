// REC-002: ルーム（RoomDO）が棚卸の操作ログを自分で D1 へ書く。端末が送る前に失われても記録が残る。
// SYNC-005: 在庫を変えるたびにルームの版（rev）が進み、端末へ配る。
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { RoomDO } from '../src/RoomDO.js'
import { makeState } from './doState.js'

function makeWs() {
  const sent = []
  let att = null
  return {
    deserializeAttachment() { return att },
    serializeAttachment(v) { att = v },
    send(d) { sent.push(JSON.parse(d)) },
    close() {},
    _sent: sent,
  }
}

function setup({ session = true } = {}) {
  const h = createD1()
  h.sqlite.prepare("INSERT INTO stores (shop_code, created_at, updated_at) VALUES ('S1', '2026-12-08', '2026-12-08')").run()
  if (session) h.sqlite.prepare("INSERT INTO sessions (id, shop_code, started_at, status, item_count, type) VALUES ('s-1', 'S1', '2026-12-08', 'active', 0, 'stock')").run()
  const sockets = []
  const state = makeState(sockets, { isActive: true, sessionId: 's-1', shopCode: 'S1' })
  let alarmAt = null
  state.storage.setAlarm = async t => { alarmAt = t }
  state.storage.deleteAll = async () => { state._store.clear() }
  const room = new RoomDO(state, { DB: h.db })
  async function join(deviceId, name) {
    const ws = makeWs()
    sockets.push(ws)
    await room.webSocketMessage(ws, JSON.stringify({ type: 'join', role: 'guest', deviceId, deviceName: name, actorId: deviceId, joinSessionId: 's-1' }))
    return ws
  }
  const send = (ws, msg) => room.webSocketMessage(ws, JSON.stringify(msg))
  const rows = () => h.sqlite.prepare('SELECT id, item_name, action, total_qty, entered_by FROM session_audit ORDER BY at, id').all()
  return { ...h, room, state, join, send, rows, alarmAt: () => alarmAt }
}

describe('操作ログを D1 へ（REC-002）', () => {
  it('入力のたびにルームが D1 へ書き、控えは空になる', async () => {
    const { join, send, rows, state } = setup()
    const a = await join('dev-a', '田中')
    await send(a, { type: 'update', ingredient: 'トマト', qty: 3, unit: '個', enteredBy: '田中' })
    await send(a, { type: 'update', ingredient: 'トマト', qty: 5, unit: '個', enteredBy: '田中', isAdd: true })
    await send(a, { type: 'remove', ingredient: 'トマト' })
    expect(rows().map(r => [r.item_name, r.action, r.total_qty])).toEqual([
      ['トマト', 'new', 3], ['トマト', 'add', 5], ['トマト', 'remove', 0],
    ])
    expect((await state.storage.list({ prefix: 'd1o:' })).size).toBe(0)
    // 端末が同じ記録を送り直しても重ならない（id が主キー）
    const ids = rows().map(r => r.id)
    expect(new Set(ids).size).toBe(3)
    expect(ids[0]).toMatch(/^\d+-[0-9a-z]{2}[0-9a-f]{10}$/)
  })

  it('D1 に書けなければ控えに残し、24時間の片付けでも消さずに10分後にもう一度', async () => {
    const h = setup()
    const a = await h.join('dev-a', '田中')
    h.room.env.DB = { ...h.db, batch: async () => { throw new Error('D1 down') }, prepare: (...x) => h.db.prepare(...x) }
    await h.send(a, { type: 'update', ingredient: 'なす', qty: 2, unit: '本', enteredBy: '田中' })
    expect(h.rows()).toEqual([])
    expect((await h.state.storage.list({ prefix: 'd1o:' })).size).toBe(1)

    await h.room.alarm()
    expect(h.alarmAt()).toBeGreaterThan(Date.now())
    expect((await h.state.storage.list({ prefix: 'd1o:' })).size).toBe(1)   // 消していない

    h.room.env.DB = h.db   // 直った
    await h.room.alarm()
    expect(h.rows().map(r => r.item_name)).toEqual(['なす'])
    expect(h.state._store.size).toBe(0)   // 書けてから片付けた
  })

  it('その店のセッション行が無い記録は書かない（他店へ差し込ませない）', async () => {
    const { join, send, rows, state } = setup({ session: false })
    const a = await join('dev-a', '田中')
    await send(a, { type: 'update', ingredient: 'トマト', qty: 1, unit: '個', enteredBy: '田中' })
    expect(rows()).toEqual([])
    expect((await state.storage.list({ prefix: 'd1o:' })).size).toBe(0)
  })

  it('中身は書き換えられない（item_id の後埋めだけ通る）', async () => {
    const { join, send, sqlite } = setup()
    const a = await join('dev-a', '田中')
    await send(a, { type: 'update', ingredient: 'トマト', qty: 3, unit: '個', enteredBy: '田中' })
    expect(() => sqlite.prepare('UPDATE session_audit SET total_qty = 99').run()).toThrow(/append-only/)
    expect(() => sqlite.prepare("UPDATE session_audit SET entered_by = '鈴木'").run()).toThrow(/append-only/)
    expect(() => sqlite.prepare("UPDATE session_audit SET item_id = 'itm_x'").run()).not.toThrow()
  })
})

describe('在庫の版（SYNC-005）', () => {
  it('変えるたびに版が進み、他の人へは update に、本人へは rev で届く。参加時にも今の版', async () => {
    const { join, send, room } = setup()
    const a = await join('dev-a', '田中')
    const b = await join('dev-b', '鈴木')
    expect(b._sent.find(m => m.type === 'joined').rev).toBe(0)
    await send(a, { type: 'update', ingredient: 'トマト', qty: 3, unit: '個', enteredBy: '田中' })
    await send(a, { type: 'remove', ingredient: 'トマト' })
    expect(a._sent.filter(m => m.type === 'rev').map(m => m.rev)).toEqual([1, 2])
    expect(b._sent.find(m => m.type === 'update').rev).toBe(1)
    expect(b._sent.find(m => m.type === 'remove').rev).toBe(2)
    await send(a, { type: 'update', ingredient: 'なす', qty: 1, unit: '本', enteredBy: '田中' })
    expect((await room.state.storage.get('inventory')).なす.rev).toBe(3)
    const c = await join('dev-c', '佐藤')
    expect(c._sent.find(m => m.type === 'joined').rev).toBe(3)
  })
})
