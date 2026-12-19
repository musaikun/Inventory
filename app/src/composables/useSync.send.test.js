// useSync がルームへ送るメッセージ（TS-001 段階3）: 送る所はどれも shared/wsMessage.ts の送り口
// （sendRoomClientMsg）を通り、書く種類は端末→ルームの型（RoomClientMsg）と同じ集合であること。
// useSync は JS なので型の検査は送る中身を見ない。種類のずれはここで止める
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { isRoomClientMsgType } from '../../../shared/wsMessage.js'

const here = dirname(fileURLToPath(import.meta.url))
// 送る所は useSync.js と、そこから移した sync*.ts（REF-001）
const files = ['useSync.js', ...readdirSync(here).filter(f => /^sync\w*\.ts$/.test(f))]
const src = files.map(f => readFileSync(join(here, f), 'utf8')).join('\n')
// RoomClientMsg の種類の一覧（wsMessage.ts の _ROOM_CLIENT_MSG_TYPES。型の検査が型と一致させている）
const shared = readFileSync(join(here, '../../../shared/wsMessage.ts'), 'utf8')
const listSrc = shared.slice(shared.indexOf('const _ROOM_CLIENT_MSG_TYPES'), shared.indexOf('export function isRoomClientMsgType'))
const all = [...listSrc.matchAll(/\b([a-z_]+): true/g)].map(m => m[1])

describe('useSync の送る所', () => {
  it('ルームへの送信は送り口だけ（ws.send・sendMsg を直に呼ばない）', () => {
    expect(src).not.toMatch(/\bsendMsg\(|\.send\(/)
  })
  it('送る種類はどれも RoomClientMsg の種類で、RoomClientMsg の種類はどれも送る', () => {
    const calls = [...src.matchAll(/\b(?:sendIfOpen|sendRoomClientMsg)\(/g)].length
    const sent = [...src.matchAll(/\b(?:sendIfOpen|sendRoomClientMsg)\((?:\s*[\w.]+,)?\s*\{\s*type:\s*'([a-z_]+)'/g)].map(m => m[1])
    // sendIfOpen の定義と、その中で送り口を呼ぶ1か所は種類を書かない
    expect(sent.length).toBe(calls - 2)
    for (const t of sent) expect(isRoomClientMsgType(t), t).toBe(true)
    expect(all.length).toBeGreaterThan(20)
    for (const t of all) expect(isRoomClientMsgType(t), t).toBe(true)
    expect(new Set(sent)).toEqual(new Set(all))
  })
})
