// 同期の受け口（composables/syncInbound.ts）: 知っている種類のメッセージだけ通す。
// handleMessage（syncConnect.ts）が扱う種類は、どれも通ること（通さないとその知らせが黙って消える）
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { isRoomServerMsg } from './syncInbound.js'

const here = dirname(fileURLToPath(import.meta.url))

describe('isRoomServerMsg', () => {
  it('知っている種類は通す（ほかの項目は確かめない）', () => {
    expect(isRoomServerMsg({ type: 'joined', inventory: {} })).toBe(true)
    expect(isRoomServerMsg({ type: 'update', ingredient: 1 })).toBe(true)
    expect(isRoomServerMsg({ type: 'pong' })).toBe(true)
  })
  it('object でない・種類が無い・知らない種類は通さない', () => {
    for (const d of [undefined, null, 'joined', 3, [], {}, { type: 3 }, { type: 'ping' }, { type: 'toString' }, { type: '__proto__' }]) {
      expect(isRoomServerMsg(d)).toBe(false)
    }
  })
  it('handleMessage（syncConnect.ts）が扱う種類と、接続のときに見る joined・error はどれも通る', () => {
    const src = readFileSync(join(here, 'syncConnect.ts'), 'utf8')
    // 振り分けは _itemMsg（品目）と _roomMsg（ルーム）の2つの switch。handleMessage はその2つを呼ぶ
    const body = src.slice(src.indexOf('function _itemMsg('), src.indexOf('export function handleMessage('))
    const cases = [...body.matchAll(/^\s+case '([a-z_]+)':/gm)].map(m => m[1])
    expect(cases.length).toBeGreaterThan(20)
    for (const t of [...cases, 'joined', 'error']) expect(isRoomServerMsg({ type: t }), t).toBe(true)
  })
})
