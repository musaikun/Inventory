/**
 * 発注・入出庫の一覧は、明細を ID ごとの表にまとめて返す。ID は端末が決める（[\w-]+）ので、
 * constructor・__proto__・toString のような Object の項目の名前も来うる。その1件で一覧の読み出しが
 * 毎回 500 にならず、明細もその ID に付くこと（BUG-004）。実SQLite（全migration適用）で動かす。
 */
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { handleOrderCreate, handleOrdersGet, handleMovementCreate, handleMovementsGet } from '../src/storeHandler.js'

const CODE = 'SHOPAA'
const IDS = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'o-1']
const today = new Date().toISOString().slice(0, 10)

describe('ID が Object の名前でも一覧を返す（BUG-004）', () => {
  it('発注', async () => {
    const h = createD1(); h.seedStore(CODE)
    for (const id of IDS) {
      const r = await handleOrderCreate(h.db, CODE, { id, date: today, lines: [{ item: `品目${id}`, qty: 1 }] })
      expect(r).toEqual({ ok: true, id })
    }
    const list = await handleOrdersGet(h.db, CODE, 30)
    expect(list.map(o => [o.id, o.lines.map(l => l.item)]).sort()).toEqual(IDS.map(id => [id, [`品目${id}`]]).sort())
  })

  it('入出庫', async () => {
    const h = createD1(); h.seedStore(CODE)
    for (const id of IDS) {
      const r = await handleMovementCreate(h.db, CODE, { id, date: today, type: 'in', lines: [{ item: `品目${id}`, qty: 1 }] })
      expect(r).toEqual({ ok: true, id })
    }
    const list = await handleMovementsGet(h.db, CODE, 30)
    expect(list.map(m => [m.id, m.lines.map(l => l.item)]).sort()).toEqual(IDS.map(id => [id, [`品目${id}`]]).sort())
  })
})
