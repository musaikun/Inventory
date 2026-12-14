// ルームの表（在庫・発注・備考・再数の印・ゲストの記録 ID）は品目名・名前をキーにする。品目名・名前は端末が決めるので、
// constructor・__proto__ のような Object の項目の名前も来うる。その品目でも値が残り、無い値を有ると読まないこと（BUG-008）
import { describe, it, expect } from 'vitest'
import { RoomDO } from '../src/RoomDO.js'
import { makeState } from './doState.js'

function makeWs(attachment) {
  const sent = []
  let att = attachment ? { ...attachment } : null
  return {
    deserializeAttachment: () => att, serializeAttachment: (v) => { att = v },
    send: (d) => sent.push(JSON.parse(d)), close: () => {}, _sent: sent, _att: () => att,
  }
}
const hostWs = () => makeWs({ joined: true, deviceId: 'h1', deviceName: 'オーナー', actorId: 'owner', isHost: true })
function room(wsList, initial = {}) {
  const state = makeState(wsList, { isActive: true, sessionId: 's1', ...initial })
  return { state, room: new RoomDO(state, {}) }
}
// DO の保存は構造化複製（原型は残らない）。JSON にしたときに残っている項目を見る
const stored = (state, key) => JSON.parse(JSON.stringify(state._store.get(key) ?? {}))
const audits = (state) => [...state._store.entries()].filter(([k]) => k.startsWith('audit:')).flatMap(([, v]) => v)
const NAMES = ['constructor', '__proto__', 'toString', 'トマト']

describe('品目名が Object の名前でもルームの表に残る（BUG-008）', () => {
  it('在庫（update）・発注（order_update）・備考（note）・再数の印（recount_flag）', async () => {
    const h = hostWs()
    const { state, room: r } = room([h])
    for (const ingredient of NAMES) {
      await r._handleMessage(h, { type: 'update', ingredient, qty: 2, unit: '個' })
      await r._handleMessage(h, { type: 'order_update', ingredient, orderQty: 3, unit: '箱' })
      await r._handleMessage(h, { type: 'note', ingredient, text: 'メモ' })
      await r._handleMessage(h, { type: 'recount_flag', ingredient, on: true })
    }
    for (const key of ['inventory', 'orders', 'notes', 'recountFlags']) {
      expect([key, Object.keys(stored(state, key)).sort()]).toEqual([key, [...NAMES].sort()])
    }
    expect(audits(state).filter((e) => e.action === 'flag_recount').map((e) => e.ingredient).sort()).toEqual([...NAMES].sort())
  })

  it('無い品目を消す（remove・order_remove）と記録を足さない', async () => {
    const h = hostWs()
    const { state, room: r } = room([h])
    for (const ingredient of NAMES) {
      await r._handleMessage(h, { type: 'remove', ingredient })
      await r._handleMessage(h, { type: 'order_remove', ingredient })
    }
    expect(audits(state)).toEqual([])
  })

  it('始めるとき（session_start）にホストが送った在庫・発注・印・備考を落とさない', async () => {
    const h = hostWs()
    const { state, room: r } = room([h], { isActive: false, sessionId: '' })
    const each = (f) => Object.fromEntries(NAMES.map((n) => [n, f(n)]))
    const inventory = JSON.parse(JSON.stringify(each(() => ({ qty: 1, unit: '個' }))))
    await r._handleMessage(h, {
      type: 'session_start', sessionId: 's2', inventory,
      orders: JSON.parse(JSON.stringify(each(() => ({ orderQty: 1 })))),
      recountFlags: JSON.parse(JSON.stringify(each(() => ({ by: 'x', at: 1 })))),
      notes: JSON.parse(JSON.stringify(each(() => ({ text: 'メモ' })))),
    })
    for (const key of ['inventory', 'orders', 'notes', 'recountFlags']) {
      expect([key, Object.keys(stored(state, key)).sort()]).toEqual([key, [...NAMES].sort()])
    }
  })
})

describe('ゲストの名前が Object の名前でも記録 ID は端末の ID（BUG-008）', () => {
  it('同じ名前の2台目は1台目の ID を使う', async () => {
    const { room: r } = room([])
    for (const name of ['constructor', '__proto__', 'toString']) {
      expect(await r._recordIdFor({ deviceId: `d1-${name}`, deviceName: name, actorId: `d1-${name}` })).toBe(`d1-${name}`)
      expect(await r._recordIdFor({ deviceId: `d2-${name}`, deviceName: name, actorId: `d2-${name}` })).toBe(`d1-${name}`)
    }
  })
})
