// 在庫の変更の id（SYNC-006）: 端末は返事が来るまで送り直す。ルームは同じ id を2回当てず、受けた id を返す。
import { describe, it, expect } from 'vitest'
import { RoomDO } from './RoomDO.js'
import { makeState } from '../test/doState.js'
import { MAX_APPLIED_CHANGES, WS_RATE_MAX_CHANGES, WS_RATE_MAX_MSG } from './constants.js'

function makeWs(att) {
  const sent = []
  let _att = { ...att }
  return {
    deserializeAttachment: () => _att, serializeAttachment: (a) => { _att = a },
    send: (d) => sent.push(JSON.parse(d)), close: () => {}, _sent: sent,
  }
}
function setup() {
  const a = makeWs({ joined: true, deviceId: 'dev-1', tabId: 't1', deviceName: '端末A', isHost: true })
  const b = makeWs({ joined: true, deviceId: 'dev-2', deviceName: '端末B', isHost: false })
  const state = makeState([a, b], { isActive: true, sessionId: 's1' })
  const room = new RoomDO(state, {})
  const change = (type, item, id, qty, ws = a) => room._handleMessage(ws, { type, ingredient: item, ...(qty === undefined ? {} : { qty, unit: '', enteredBy: '端末A' }), ...(id ? { id } : {}) })
  const audits = () => a._sent.filter(m => m.type === 'audit_entry').length
  const acks = () => a._sent.filter(m => m.type === 'rev')
  return { room, state, a, b, change, audits, acks }
}

describe('在庫の変更の id', () => {
  it('受けた id を返し、ほかの端末への中継にも付ける', async () => {
    const { change, acks, b } = setup()
    await change('update', '卵', 'c1', 3)
    expect(acks()).toEqual([{ type: 'rev', rev: 1, id: 'c1' }])
    expect(b._sent.find(m => m.type === 'update')).toMatchObject({ qty: 3, id: 'c1' })
  })

  it('送り直しは2回当てない。間に入った他の人の数を戻さず、返事はする', async () => {
    const { change, acks, audits, state, b } = setup()
    await change('update', '卵', 'c1', 3)
    await change('update', '卵', 'c2', 5, b)
    await change('update', '卵', 'c1', 3)
    expect(state._store.get('inventory')['卵'].qty).toBe(5)
    expect(acks()).toEqual([{ type: 'rev', rev: 1, id: 'c1' }, { type: 'rev', rev: 1, id: 'c1' }])
    expect(audits()).toBe(2)
  })

  it('「未入力に戻す」も同じ', async () => {
    const { change, state } = setup()
    await change('update', '卵', 'c1', 3)
    await change('remove', '卵', 'c2')
    await change('update', '卵', 'c3', 4)
    await change('remove', '卵', 'c2')
    expect(state._store.get('inventory')['卵'].qty).toBe(4)
  })

  it('受けられない変更にも返事をする（しないと端末は送り続ける）', async () => {
    const { change, acks, state } = setup()
    await change('update', 'あ'.repeat(201), 'c1', 3)
    await change('update', '卵', 'c2', '3')
    expect(acks().map(m => m.id)).toEqual(['c1', 'c2'])
    expect(state._store.get('inventory')).toBeUndefined()
  })

  it('覚える id は上限まで。id の無い古い端末の変更は今までどおり', async () => {
    const { change, acks, state, a } = setup()
    for (let i = 0; i < MAX_APPLIED_CHANGES + 5; i++) {
      a.serializeAttachment({ ...a.deserializeAttachment(), _rlTime: 0 })
      await change('update', '卵', `c${i}`, i)
    }
    expect(state._store.get('applied')).toHaveLength(MAX_APPLIED_CHANGES)
    expect(state._store.get('applied').at(-1)[0]).toBe(`c${MAX_APPLIED_CHANGES + 4}`)
    a._sent.length = 0
    await change('update', '卵', '', 9)
    expect(acks()).toEqual([{ type: 'rev', rev: MAX_APPLIED_CHANGES + 6 }])
  })

  it('id の付いた変更は、ほかのメッセージと別に数える（どちらも上限はある）', async () => {
    const { room, state, a } = setup()
    const send = (m) => room.webSocketMessage(a, JSON.stringify(m))
    for (let i = 0; i < WS_RATE_MAX_CHANGES + 10; i++) await send({ type: 'update', ingredient: `品${i}`, qty: i, unit: '', id: `c${i}` })
    expect(Object.keys(state._store.get('inventory'))).toHaveLength(WS_RATE_MAX_CHANGES)
    for (let i = 0; i < WS_RATE_MAX_MSG + 10; i++) await send({ type: 'update', ingredient: `古${i}`, qty: i, unit: '' })
    expect(Object.keys(state._store.get('inventory'))).toHaveLength(WS_RATE_MAX_CHANGES + WS_RATE_MAX_MSG)
  })
})
