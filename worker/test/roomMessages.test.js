// ルームの小さなメッセージの約束（RoomDO._handleMessage）。誰が何をできるか・何が残るか・誰に届くか。
// 再数の印・済み・チャット・名前・解散・終了・入力中・競合・品目の追加の依頼（QA-03 で測っていなかった分）
import { describe, it, expect } from 'vitest'
import { RoomDO } from '../src/RoomDO.js'
import { makeState } from './doState.js'
import { MAX_CHAT_MESSAGES, MAX_CHAT_TEXT_LEN, MAX_DEVICE_NAME_LEN } from '../src/constants.js'

function makeWs(attachment) {
  const sent = [], closed = []
  let att = attachment ? { ...attachment } : null
  return {
    deserializeAttachment: () => att, serializeAttachment: (v) => { att = v },
    send: (d) => sent.push(JSON.parse(d)), close: (code, reason) => closed.push({ code, reason }),
    _sent: sent, _closed: closed, _att: () => att,
  }
}
const hostWs = () => makeWs({ joined: true, deviceId: 'h1', deviceName: 'オーナー', actorId: 'owner', isHost: true })
const guestWs = (id = 'g1', name = '山田') => makeWs({ joined: true, deviceId: id, deviceName: name, actorId: id, isHost: false })
function room(wsList, initial = {}) {
  const state = makeState(wsList, { isActive: true, sessionId: 's1', ...initial })
  state.storage.deleteAll = async () => state._store.clear()
  return { state, room: new RoomDO(state, {}) }
}
const types = (ws) => ws._sent.map((m) => m.type)
const audits = (state) => [...state._store.entries()].filter(([k]) => k.startsWith('audit:')).flatMap(([, v]) => v)

describe('再数の印（recount_flag）', () => {
  it('付ける・外すと操作ログに残り、他の人へ届く。同じ状態の再送はログを増やさない', async () => {
    const h = hostWs(), g = guestWs()
    const { state, room: r } = room([h, g], { inventory: { トマト: { qty: 3, unit: '個' } } })
    await r._handleMessage(g, { type: 'recount_flag', ingredient: 'トマト', on: true })
    expect(state._store.get('recountFlags').トマト.by).toBe('山田')
    expect(audits(state).map((e) => [e.action, e.totalQty, e.enteredBy])).toEqual([['flag_recount', 3, '山田']])
    expect(h._sent.find((m) => m.type === 'recount_flag')).toMatchObject({ ingredient: 'トマト', on: true, fromDeviceId: 'g1' })
    expect(g._sent.some((m) => m.type === 'recount_flag'), '送った本人には返さない').toBe(false)

    await r._handleMessage(g, { type: 'recount_flag', ingredient: 'トマト', on: true })
    expect(audits(state)).toHaveLength(1)

    await r._handleMessage(h, { type: 'recount_flag', ingredient: 'トマト', on: false })
    expect(state._store.get('recountFlags')).toEqual({})
    expect(audits(state).map((e) => e.action)).toEqual(['flag_recount', 'unflag_recount'])
  })

  it('品目名が空・長すぎるものは受けない', async () => {
    const g = guestWs()
    const { state, room: r } = room([g])
    await r._handleMessage(g, { type: 'recount_flag', ingredient: '', on: true })
    await r._handleMessage(g, { type: 'recount_flag', ingredient: 'x'.repeat(1000), on: true })
    expect(state._store.get('recountFlags')).toBeUndefined()
    expect(audits(state)).toHaveLength(0)
  })
})

describe('済み（done・undone）と退出', () => {
  it('途中の「済み」は参加者の状態に残り、最後の「済み」は残さない。取り消せる', async () => {
    const h = hostWs(), g = guestWs()
    const { room: r } = room([h, g])
    await r._handleMessage(g, { type: 'done' })
    expect(g._att().isDone).toBe(true)
    expect(h._sent.find((m) => m.type === 'done')).toMatchObject({ deviceName: '山田', fromDeviceId: 'g1', isFinal: false })
    expect(h._sent.find((m) => m.type === 'participants').list.find((p) => p.deviceId === 'g1').isDone).toBe(true)

    await r._handleMessage(g, { type: 'undone' })
    expect(g._att().isDone).toBe(false)

    h._sent.length = 0
    await r._handleMessage(g, { type: 'done', isFinal: true })
    expect(g._att().isDone).toBe(false)
    expect(types(h)).toEqual(['done'])
  })

  it('退出すると以降は参加していない扱いになり、残りの人へ参加者を知らせる', async () => {
    const h = hostWs(), g = guestWs()
    const { room: r } = room([h, g])
    await r._handleMessage(g, { type: 'leave' })
    expect(g._att()).toEqual({ leftCleanly: true })
    expect(h._sent.at(-1).list.map((p) => p.deviceId)).toEqual(['h1'])
    await r._handleMessage(g, { type: 'message', text: 'まだいる' })
    expect(g._sent.at(-1)).toEqual({ type: 'error', code: 'join_required' })
  })
})

describe('チャット', () => {
  it('前後の空白を落として残し、全員へ届ける。空は残さない。長すぎる文は切る', async () => {
    const h = hostWs(), g = guestWs()
    const { state, room: r } = room([h, g])
    await r._handleMessage(g, { type: 'message', text: '  トマト少ない  ', replyTo: { id: 'm0', text: 'x'.repeat(300), senderName: 'オーナー' } })
    await r._handleMessage(g, { type: 'message', text: '   ' })
    await r._handleMessage(g, { type: 'message', text: 'あ'.repeat(MAX_CHAT_TEXT_LEN + 10) })
    const saved = state._store.get('messages')
    expect(saved.map((m) => m.text.length)).toEqual([6, MAX_CHAT_TEXT_LEN])
    expect(saved[0]).toMatchObject({ text: 'トマト少ない', senderName: '山田', senderId: 'g1' })
    expect(saved[0].replyTo.text).toHaveLength(100)
    expect(saved[1].replyTo).toBeNull()
    expect(h._sent.filter((m) => m.type === 'message')).toHaveLength(2)
    expect(g._sent.filter((m) => m.type === 'message'), '送った本人にも届く').toHaveLength(2)
  })

  it(`残すのは新しい ${MAX_CHAT_MESSAGES} 件まで`, async () => {
    const g = guestWs()
    const old = Array.from({ length: MAX_CHAT_MESSAGES }, (_, i) => ({ id: `m${i}`, text: String(i), senderId: 'g1' }))
    const { state, room: r } = room([g], { messages: old })
    await r._handleMessage(g, { type: 'message', text: '新しい' })
    const saved = state._store.get('messages')
    expect(saved).toHaveLength(MAX_CHAT_MESSAGES)
    expect(saved[0].id).toBe('m1')
    expect(saved.at(-1).text).toBe('新しい')
  })

  it('取り消せるのは自分が送ったものだけ', async () => {
    const h = hostWs(), g = guestWs()
    const msgs = [{ id: 'a', text: '山田の', senderId: 'g1' }, { id: 'b', text: 'オーナーの', senderId: 'h1' }]
    const { state, room: r } = room([h, g], { messages: msgs })
    await r._handleMessage(g, { type: 'message_delete', id: 'b' })
    await r._handleMessage(g, { type: 'message_delete', id: 'nope' })
    await r._handleMessage(g, { type: 'message_delete' })
    expect(state._store.get('messages').map((m) => m.id)).toEqual(['a', 'b'])
    await r._handleMessage(g, { type: 'message_delete', id: 'a' })
    expect(state._store.get('messages').map((m) => m.id)).toEqual(['b'])
    expect(h._sent.at(-1)).toEqual({ type: 'message_deleted', id: 'a' })
  })
})

describe('名前を変える（rename）', () => {
  it('他の人と同じ名前は断る。同じ人（同じ actor）の別の端末の名前とは重なってよい', async () => {
    const h = hostWs(), g = guestWs()
    const twin = makeWs({ joined: true, deviceId: 'g1b', deviceName: '山田（2台目）', actorId: 'g1', isHost: false })
    const { room: r } = room([h, g, twin])
    await r._handleMessage(g, { type: 'rename', deviceName: 'オーナー' })
    expect(g._sent.at(-1)).toEqual({ type: 'error', code: 'name_taken', context: 'rename' })
    expect(g._att().deviceName).toBe('山田')

    await r._handleMessage(g, { type: 'rename', deviceName: '山田（2台目）' })
    expect(g._att().deviceName).toBe('山田（2台目）')

    await r._handleMessage(g, { type: 'rename', deviceName: 'あ'.repeat(MAX_DEVICE_NAME_LEN + 5) })
    expect(g._att().deviceName).toHaveLength(MAX_DEVICE_NAME_LEN)
    expect(h._sent.at(-1).type).toBe('participants')
  })
})

describe('ホストだけができること', () => {
  it('解散: ゲストからは何も起きない。ホストなら全員へ知らせ、ルームを消して接続を閉じる', async () => {
    const h = hostWs(), g = guestWs()
    const { state, room: r } = room([h, g], { inventory: { トマト: { qty: 1 } } })
    await r._handleMessage(g, { type: 'dissolve' })
    expect(state._store.get('inventory')).toBeTruthy()

    await r._handleMessage(h, { type: 'dissolve' })
    expect(g._sent.at(-1)).toEqual({ type: 'dissolved' })
    expect(state._store.size).toBe(0)
    expect(g._closed).toEqual([{ code: 1000, reason: 'Room dissolved' }])
    expect(h._closed).toHaveLength(1)
  })

  it('終了: 完了か未完かと品目の数を知らせ、ルームを止める（ゲストからは何も起きない）', async () => {
    const h = hostWs(), g = guestWs()
    const { state, room: r } = room([h, g], { inventory: { a: {}, b: {} } })
    await r._handleMessage(g, { type: 'session_end', status: 'completed' })
    expect(state._store.get('isActive')).toBe(true)
    await r._handleMessage(h, { type: 'session_end', status: 'completed' })
    expect(state._store.get('isActive')).toBe(false)
    expect(g._sent.at(-1)).toEqual({ type: 'session_ended', status: 'completed', sessionId: 's1', itemCount: 2 })
    await r._handleMessage(h, { type: 'session_end', status: 'なにか' })
    expect(g._sent.at(-1).status).toBe('incomplete')
  })

  it('競合中の品目の一覧はホストだけが配る', async () => {
    const h = hostWs(), g = guestWs()
    const { room: r } = room([h, g])
    await r._handleMessage(g, { type: 'conflict_lock', ingredients: ['トマト'] })
    expect(types(h)).not.toContain('conflict_lock')
    await r._handleMessage(h, { type: 'conflict_lock', ingredients: ['トマト', 1] })
    expect(g._sent.at(-1)).toEqual({ type: 'conflict_lock', ingredients: ['トマト', '1'] })
  })
})

describe('入力中・競合の知らせ', () => {
  it('入力中は送った人以外へ、送り主の端末を付けて届ける', async () => {
    const h = hostWs(), g = guestWs()
    const { room: r } = room([h, g])
    await r._handleMessage(g, { type: 'typing', ingredient: 'トマト', active: 1 })
    expect(h._sent.at(-1)).toEqual({ type: 'typing', ingredient: 'トマト', active: true, deviceId: 'g1', deviceName: '山田' })
    expect(types(g)).not.toContain('typing')
  })

  it('競合の知らせは名前が無ければ送り主の名前、単位は文字にして届ける', async () => {
    const h = hostWs(), g = guestWs()
    const { room: r } = room([h, g])
    await r._handleMessage(g, { type: 'conflict_notify', ingredient: 'トマト', guestQty: 3, guestUnit: 1, hostQty: 5 })
    expect(h._sent.at(-1)).toEqual({ type: 'conflict_notify', ingredient: 'トマト', fromName: '山田', guestQty: 3, guestUnit: '1', hostQty: 5, hostUnit: undefined })
  })
})

describe('品目の追加の依頼', () => {
  it('ゲストの依頼はホストへ届き、ホストの答えは依頼した人へだけ返る', async () => {
    const h = hostWs(), g = guestWs(), other = guestWs('g2', '佐藤')
    const { room: r } = room([h, g, other])
    await r._handleMessage(g, { type: 'item_add_request', name: '  ナス ', requestId: 'q1', unit: '本' })
    expect(h._sent.at(-1)).toEqual({ type: 'item_add_request', requestId: 'q1', name: 'ナス', unit: '本', code: '', fromDeviceId: 'g1', fromDeviceName: '山田' })

    await r._handleMessage(other, { type: 'item_add_response', requestId: 'q1', approved: true, name: 'ナス' })
    expect(types(g), 'ゲストは答えられない').not.toContain('item_add_response')

    await r._handleMessage(h, { type: 'item_add_response', requestId: 'q1', approved: true, name: 'ナス' })
    expect(g._sent.at(-1)).toEqual({ type: 'item_add_response', requestId: 'q1', approved: true, name: 'ナス' })
    expect(types(other)).not.toContain('item_add_response')

    await r._handleMessage(h, { type: 'item_add_response', requestId: 'q1', approved: true })
    expect(g._sent.filter((m) => m.type === 'item_add_response'), '同じ依頼に2度は返さない').toHaveLength(1)
  })

  it('ホストがいなければすぐ断る。名前か依頼の ID が無ければ受けない', async () => {
    const g = guestWs()
    const { room: r } = room([g])
    await r._handleMessage(g, { type: 'item_add_request', name: 'ナス', requestId: 'q1' })
    expect(g._sent.at(-1)).toEqual({ type: 'item_add_response', requestId: 'q1', approved: false, reason: 'host_offline', name: 'ナス' })
    const n = g._sent.length
    await r._handleMessage(g, { type: 'item_add_request', name: ' ', requestId: 'q2' })
    await r._handleMessage(g, { type: 'item_add_request', name: 'ナス' })
    expect(g._sent).toHaveLength(n)
  })
})
