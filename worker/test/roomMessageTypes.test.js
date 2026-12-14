// ルームのメッセージの種類と shared/wsMessage.ts の型の突き合わせ（TS-001 段階3）。
// 受ける種類（_handleMessage の case の文字）と送る種類の対応は、型の検査では止まらない。ここで種類のずれを止める:
//   - RoomDO が受ける種類（_handleMessage の case）と、端末→ルームの種類（RoomClientMsg）が同じ
//   - RoomDO が書く種類（type: '…'）は、ルーム→端末の種類（RoomServerMsg）のどれか（ping は端末→ルームの生存確認の文字列）
//   - 実際に送ったメッセージの種類も、ルーム→端末の種類のどれか
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { RoomDO } from '../src/RoomDO.js'
import { makeState } from './doState.js'
import { isRoomServerMsgType, isRoomClientMsgType } from '../../shared/wsMessage.js'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')
// RoomDO（.js か .ts）と、そこから分けたルームの部品（room*.ts: メッセージの処理・配信など。REF-001）
const roomFiles = readdirSync(new URL('../src/', import.meta.url)).filter((f) => /^RoomDO\.(js|ts)$|^room\w*\.ts$/.test(f)).sort()
const roomDoSrc = read(`../src/${roomFiles.find((f) => f.startsWith('RoomDO.'))}`)
const roomSrc = roomFiles.map((f) => read(`../src/${f}`)).join('\n')
const sharedSrc = read('../../shared/wsMessage.ts')

// shared の種類の一覧（Record）のキー
function recordKeys(name) {
  const m = sharedSrc.match(new RegExp(`const ${name}: Record<[^>]+> = \\{([\\s\\S]*?)\\n\\}`))
  if (!m) throw new Error(`${name} が読めない`)
  return [...m[1].matchAll(/(\w+): true/g)].map((x) => x[1]).sort()
}
function handledTypes() {
  const start = roomDoSrc.indexOf('async _handleMessage(ws')
  const end = roomDoSrc.indexOf('async webSocketClose(')
  return [...new Set([...roomDoSrc.slice(start, end).matchAll(/^\s*case '(\w+)':/gm)].map((m) => m[1]))].sort()
}

describe('ルームのメッセージの種類（RoomDO と shared/wsMessage）', () => {
  it('RoomDO が受ける種類と、端末→ルームの種類が同じ', () => {
    const client = recordKeys('_ROOM_CLIENT_MSG_TYPES')
    expect(client.length).toBeGreaterThan(20)
    expect(handledTypes()).toEqual(client)
    for (const t of client) expect(isRoomClientMsgType(t)).toBe(true)
  })

  it('RoomDO が書く種類は、ルーム→端末の種類のどれか。ルーム→端末の種類はどれも RoomDO が書く', () => {
    const written = [...new Set([...roomSrc.matchAll(/\btype:\s*'(\w+)'/g)].map((m) => m[1]))].filter((t) => t !== 'ping').sort()
    expect(written.filter((t) => !isRoomServerMsgType(t))).toEqual([])
    expect(written).toEqual(recordKeys('_ROOM_SERVER_MSG_TYPES'))
  })

  it('実際に送ったメッセージの種類も、ルーム→端末の種類のどれか', async () => {
    const sent = []
    const makeWs = (att) => {
      let a = { ...att }
      return {
        deserializeAttachment: () => a, serializeAttachment: (v) => { a = v },
        send: (d) => sent.push(JSON.parse(d)), close: () => {},
      }
    }
    const h = makeWs({ joined: true, deviceId: 'h1', deviceName: 'オーナー', actorId: 'owner', isHost: true })
    const g = makeWs({ joined: true, deviceId: 'g1', deviceName: '山田', actorId: 'g1', isHost: false })
    const state = makeState([h, g], { isActive: true, sessionId: 's1', inventory: { トマト: { qty: 3, unit: '個' } } })
    state.storage.deleteAll = async () => state._store.clear()
    const r = new RoomDO(state, {})
    const steps = [
      [g, { type: 'ping' }],
      [h, { type: 'config', order: ['トマト'], prices: { トマト: 100 } }],
      [g, { type: 'update', ingredient: 'トマト', qty: 5, unit: '個', enteredBy: '山田' }],
      [g, { type: 'remove', ingredient: 'トマト' }],
      [g, { type: 'order_update', ingredient: 'トマト', orderQty: 2, unit: '個', lot: 1, enteredBy: '山田' }],
      [g, { type: 'order_remove', ingredient: 'トマト' }],
      [g, { type: 'note', ingredient: 'トマト', text: '傷あり' }],
      [g, { type: 'recount_flag', ingredient: 'トマト', on: true }],
      [g, { type: 'done', isFinal: false }],
      [g, { type: 'undone' }],
      [g, { type: 'message', text: 'こんにちは', replyTo: null }],
      [g, { type: 'typing', ingredient: 'トマト', active: true }],
      [g, { type: 'conflict_notify', ingredient: 'トマト', fromName: '山田', guestQty: 1, hostQty: 2 }],
      [h, { type: 'conflict_lock', ingredients: ['トマト'] }],
      [g, { type: 'item_add_request', name: 'なす', unit: '本', code: '', requestId: 'r1' }],
      [h, { type: 'item_add_response', requestId: 'r1', approved: true, name: 'なす' }],
      [g, { type: 'rename', deviceName: 'オーナー' }],
      [h, { type: 'guests_closed', closed: true }],
      [g, { type: 'leave' }],
      [h, { type: 'session_end', status: 'completed' }],
      [h, { type: 'dissolve' }],
    ]
    for (const [ws, msg] of steps) await r._handleMessage(ws, msg)
    const kinds = [...new Set(sent.map((m) => m.type))]
    expect(kinds.length).toBeGreaterThan(15)
    expect(kinds.filter((t) => !isRoomServerMsgType(t))).toEqual([])
  })
})
