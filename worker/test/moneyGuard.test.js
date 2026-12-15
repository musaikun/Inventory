// 金額を見られない人への応答から金額を落とし、その人の保存では金額を前の版から戻す（moneyGuard.js・段 2-3 の money）。
// 落とし漏れはアルバイトのトークンで単価が読める穴に、戻し漏れは店の単価・在庫金額が消える事故になる。
import { describe, it, expect } from 'vitest'
import { stripConfigMoney, restoreConfigMoney, stripSnapshotMoney, stripLinesMoney, restoreSnapshotMoney } from '../src/moneyGuard.js'

const snap = () => ({
  date: '2026-12-01', totalValue: 1560,
  items: [
    { item: 'トマト', qty: 3, unitPrice: 120, subtotal: 360 },
    { item: '豚バラ', qty: 1.5, unitPrice: 800, subtotal: 1200 },
  ],
  participants: [
    { name: 'A', totalValue: 360, items: [{ item: 'トマト', qty: 3, subtotal: 360 }] },
    { name: 'B', totalValue: 1200, items: [{ item: '豚バラ', qty: 1.5, subtotal: 1200 }] },
  ],
})
const noMoney = (s) => {
  const t = JSON.stringify(s)
  for (const v of ['120', '800', '360', '1200', '1560']) expect(t, `金額 ${v} が残っている`).not.toMatch(new RegExp(`[:\\[,]${v}[,}\\]]`))
}

describe('応答から金額を落とす', () => {
  it('config: 単価の表は空、ほかはそのまま。config でなければ触らない', () => {
    expect(stripConfigMoney({ order: ['トマト'], prices: { トマト: 120 } })).toEqual({ order: ['トマト'], prices: {} })
    for (const v of [null, undefined, [1], 'x']) expect(stripConfigMoney(v)).toBe(v)
  })

  it('履歴の1件: 在庫金額・単価・小計・参加者の金額を null に（数量・名前は残す）', () => {
    const out = stripSnapshotMoney(snap())
    noMoney(out)
    expect(out.totalValue).toBeNull()
    expect(out.items[0]).toEqual({ item: 'トマト', qty: 3, unitPrice: null, subtotal: null })
    expect(out.participants[1]).toEqual({ name: 'B', totalValue: null, items: [{ item: '豚バラ', qty: 1.5, subtotal: null }] })
  })

  it('履歴の1件: 形の崩れた行・参加者はそのまま、items が無くても落ちない', () => {
    const out = stripSnapshotMoney({ totalValue: 9, items: [null, 'x'], participants: [null, { name: 'C', totalValue: 9 }] })
    expect(out).toEqual({ totalValue: null, items: [null, 'x'], participants: [null, { name: 'C', totalValue: null }] })
    expect(stripSnapshotMoney({ totalValue: 9 })).toEqual({ totalValue: null })
    for (const v of [null, [1], 0]) expect(stripSnapshotMoney(v)).toBe(v)
  })

  it('明細: 在庫金額・単価・小計を null に。誤りの応答（_status）は触らない', () => {
    const out = stripLinesMoney({ totalValue: 1560, lines: [{ item: 'トマト', qty: 3, unitPrice: 120, subtotal: 360 }, null] })
    expect(out).toEqual({ totalValue: null, lines: [{ item: 'トマト', qty: 3, unitPrice: null, subtotal: null }, null] })
    const err = { _status: 404, totalValue: 5 }
    expect(stripLinesMoney(err)).toBe(err)
    expect(stripLinesMoney({ totalValue: 5 })).toEqual({ totalValue: null })
    expect(stripLinesMoney(null)).toBeNull()
  })
})

describe('保存では金額を前の版から戻す（送られてきた金額は採らない）', () => {
  it('config: 単価は前の値。前が無ければ空。config でなければ触らない', () => {
    expect(restoreConfigMoney({ prices: { トマト: 120 } }, { prices: { トマト: 1 }, order: [] })).toEqual({ prices: { トマト: 120 }, order: [] })
    expect(restoreConfigMoney(null, { prices: { トマト: 1 } })).toEqual({ prices: {} })
    expect(restoreConfigMoney({ prices: [1] }, { prices: {} })).toEqual({ prices: {} })
    expect(restoreConfigMoney({}, null)).toBeNull()
  })

  it('数量が変わっていなければ、在庫金額・小計・参加者の金額は前の値（送られた値は無視）', () => {
    const sent = stripSnapshotMoney(snap())
    sent.items[0].unitPrice = 1; sent.items[0].subtotal = 1; sent.totalValue = 2   // 細工した値も採らない
    expect(restoreSnapshotMoney(snap(), sent)).toEqual(snap())
  })

  it('数量が変わった行は 単価×数量 を四捨五入、在庫金額は小計の合計', () => {
    const sent = stripSnapshotMoney(snap())
    sent.items[1].qty = 1.333
    const out = restoreSnapshotMoney(snap(), sent)
    expect(out.items[1]).toEqual({ item: '豚バラ', qty: 1.333, unitPrice: 800, subtotal: 1066 })
    expect(out.totalValue).toBe(360 + 1066)
  })

  it('前の版に無い品目は単価を知らないので null。行の数が変われば在庫金額を数え直す', () => {
    const sent = stripSnapshotMoney(snap())
    sent.items.push({ item: '新しい品目', qty: 2, unitPrice: 999, subtotal: 1998 })
    const out = restoreSnapshotMoney(snap(), sent)
    expect(out.items[2]).toEqual({ item: '新しい品目', qty: 2, unitPrice: null, subtotal: null })
    expect(out.totalValue).toBe(1560)

    const fewer = stripSnapshotMoney(snap())
    fewer.items.pop()
    expect(restoreSnapshotMoney(snap(), fewer).totalValue).toBe(360)
  })

  it('数量が空の行は小計に入れない。小計が1つも無ければ在庫金額は null', () => {
    const sent = stripSnapshotMoney(snap())
    sent.items[0].qty = null
    const out = restoreSnapshotMoney(snap(), sent)
    expect(out.items[0].subtotal).toBeNull()
    expect(out.totalValue).toBe(1200)

    const none = { items: [{ item: 'X', qty: 1 }] }
    expect(restoreSnapshotMoney(null, none)).toEqual({ totalValue: null, items: [{ item: 'X', qty: 1, unitPrice: null, subtotal: null }] })
  })

  it('前の版が無ければ金額はすべて null（送られてきた値は採らない）', () => {
    const out = restoreSnapshotMoney(undefined, snap())
    expect(out.totalValue).toBeNull()
    expect(out.items.every((it) => it.unitPrice === null && it.subtotal === null)).toBe(true)
    expect(out.participants.every((p) => p.totalValue === null && p.items.every((it) => it.subtotal === null))).toBe(true)
  })

  it('参加者は名前と品目名で前の値を戻す。知らない人・品目は null、形の崩れた値はそのまま', () => {
    const sent = { items: snap().items, participants: [
      { name: 'A', totalValue: 5, items: [{ item: 'トマト', subtotal: 5 }, { item: '知らない', subtotal: 5 }, null] },
      { name: 'Z', totalValue: 5 },
      null,
    ] }
    const out = restoreSnapshotMoney(snap(), sent)
    expect(out.participants[0]).toEqual({ name: 'A', totalValue: 360, items: [{ item: 'トマト', subtotal: 360 }, { item: '知らない', subtotal: null }, null] })
    expect(out.participants[1]).toEqual({ name: 'Z', totalValue: null })
    expect(out.participants[2]).toBeNull()
  })

  it('items が配列でない・行が崩れている・保存が履歴でないときも落ちない', () => {
    expect(restoreSnapshotMoney(snap(), { totalValue: 9 })).toEqual({ totalValue: null })   // 行が無い＝数量が変わった扱い
    expect(restoreSnapshotMoney(snap(), { items: [null] }).items).toEqual([null])
    for (const v of [null, [1], 'x']) expect(restoreSnapshotMoney(snap(), v)).toBe(v)
  })
})
