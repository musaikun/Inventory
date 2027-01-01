// 棚卸の記録の細部（分ける前に固定する）: 完了時の組み立て・過去の取込・CSV・リモートの版との比べ方
import { describe, it, expect, beforeEach, vi } from 'vitest'

async function fresh() {
  vi.resetModules()
  return (await import('./useHistory.js')).useHistory()
}
beforeEach(() => { localStorage.clear() })

describe('完了時の組み立て（buildSnapshot）', () => {
  const inv = {
    トマト: { qty: 2.5, unit: '個', updatedAt: 1000, enteredBy: '高木' },
    牛乳: { qty: 3, unit: '本', updatedAt: 2000, enteredBy: '佐藤' },
    塩: { qty: 1, unit: '袋', updatedAt: 3000, enteredBy: '' },
  }
  const build = (h, over = {}) => {
    const a = { inventory: inv, prices: { トマト: 101, 牛乳: 200 }, order: ['トマト', '牛乳', '玉ねぎ'], codes: { トマト: 'T1' }, entryLog: ['牛乳', 'トマト'],
      auditLog: [{ action: 'set', ingredient: '塩', enteredBy: '鈴木' }], recountFlags: { 牛乳: true }, categories: { トマト: '野菜' }, sessionId: 77, activeMs: 5000,
      lotSizes: { 牛乳: '12' }, prevMonths: { トマト: '8' }, tagsA: { トマト: ['冷蔵', '奥'] }, tagsB: { 牛乳: '棚1' }, axisNames: ['場所', '棚'],
      layout: { categoryOrder: ['野菜'], axisGroupsA: ['冷蔵'], axisGroupsB: ['棚1'] }, takenDate: '2026-01-05', ...over }
    return h.buildSnapshot(a.inventory,
      { prices: a.prices, order: a.order, codes: a.codes, categories: a.categories, lotSizes: a.lotSizes, prevMonths: a.prevMonths, tagsA: a.tagsA, tagsB: a.tagsB, axisNames: a.axisNames, layout: a.layout },
      { entryLog: a.entryLog, auditLog: a.auditLog, recountFlags: a.recountFlags, sessionId: a.sessionId, activeMs: a.activeMs, takenDate: a.takenDate })
  }

  it('品目の行: 並び・小計（円に丸める）・旗・入数・前月・軸（複数は |）', async () => {
    const s = build(await fresh())
    expect(s.items.map(i => i.item)).toEqual(['トマト', '牛乳', '玉ねぎ', '塩'])
    expect(s.items[0]).toEqual({ item: 'トマト', qty: 2.5, at: 1000, unit: '個', unitPrice: 101, subtotal: 253, code: 'T1', flagged: false, category: '野菜', lotSize: '', prevMonth: '8', tagA: '冷蔵|奥', tagB: '' })
    expect(s.items[1]).toMatchObject({ flagged: true, lotSize: '12', tagB: '棚1', subtotal: 600, category: null, code: '' })
    expect(s.items[2]).toMatchObject({ qty: null, unit: '', subtotal: null, at: null })
    expect(s.totalValue).toBe(853)
  })

  it('記録の項目: 旗の一覧・セッション（文字に）・作業時間・軸の名前・並びを写す', async () => {
    const s = build(await fresh())
    expect(s).toMatchObject({ date: '2026-01-05', entryLog: ['牛乳', 'トマト'], flaggedItems: ['牛乳'], sessionId: '77', activeMs: 5000, axisNames: ['場所', '棚'],
      categoryOrder: ['野菜'], axisGroupsA: ['冷蔵'], axisGroupsB: ['棚1'] })
    expect(s.auditLog).toHaveLength(1)
    const bare = build(await fresh(), { recountFlags: null, sessionId: null, activeMs: '5', axisNames: null, layout: null, entryLog: null, auditLog: null, prices: {} })
    expect(bare).toMatchObject({ flaggedItems: [], sessionId: null, activeMs: null, axisNames: ['', ''], categoryOrder: [], axisGroupsA: [], axisGroupsB: [], entryLog: [], auditLog: [], totalValue: null, participants: [expect.anything(), expect.anything()] })
  })

  it('参加者: 品目ごとの最後に入れた人。名前の無い品目は操作ログから。値段が無ければ金額は null', async () => {
    const s = build(await fresh())
    const p = Object.fromEntries(s.participants.map(x => [x.name, x]))
    expect(Object.keys(p).sort()).toEqual(['佐藤', '鈴木', '高木'])
    expect(p['高木']).toMatchObject({ totalValue: 253 })
    expect(p['高木'].items[0]).toMatchObject({ item: 'トマト', at: 1000 })
    expect(p['鈴木']).toMatchObject({ totalValue: null })
    expect(p['鈴木'].items.map(i => i.item)).toEqual(['塩'])
  })

  it('未入力の品目は参加者に入れない（同じ名前が入れた品目でも）', async () => {
    const h = await fresh()
    const s = h.buildSnapshot({ トマト: { qty: 1, enteredBy: '高木' } }, { prices: {}, order: ['トマト', '牛乳'], codes: {} }, { entryLog: [], auditLog: [{ action: 'set', ingredient: '牛乳', enteredBy: '高木' }] })
    expect(s.participants).toEqual([{ name: '高木', items: [expect.objectContaining({ item: 'トマト' })], totalValue: null }])
  })
})

describe('過去の取込（importPastSnapshot）', () => {
  it('名前は item か name。空の数は null、数でないものも null。単価は unitPrice か price', async () => {
    const h = await fresh()
    const s = h.importPastSnapshot({ date: '2026-01-01', sessionId: 9, importBatchId: 'b1', items: [
      { item: ' トマト ', qty: '2', price: 100, code: 'T', category: '野菜', lotSize: '6', prevMonth: '3', unit: '個' },
      { name: '牛乳', qty: '', unitPrice: 50 },
      { name: '塩', qty: 'abc' },
      { name: '  ' },
    ] })
    expect(s.items).toEqual([
      { item: 'トマト', qty: 2, unit: '個', unitPrice: 100, subtotal: 200, code: 'T', flagged: false, category: '野菜', lotSize: '6', prevMonth: '3', tagA: '', tagB: '' },
      { item: '牛乳', qty: null, unit: '', unitPrice: 50, subtotal: null, code: '', flagged: false, category: null, lotSize: '', prevMonth: '', tagA: '', tagB: '' },
      expect.objectContaining({ item: '塩', qty: null }),
    ])
    expect(s).toMatchObject({ totalValue: 200, sessionId: '9', importBatchId: 'b1', source: 'import' })
    expect(h.getSnapshotBySessionId('9')).toBeTruthy()
  })

  it('名前のある行が1つも無ければ入れない', async () => {
    const h = await fresh()
    expect(h.importPastSnapshot({ date: '2026-01-01', items: [{ name: '' }] })).toBeNull()
    expect(h.getSnapshots()).toEqual([])
  })
})

describe('CSV（exportSnapshotCSV）', () => {
  const snap = {
    date: '2026-01-05', totalValue: 300, categoryOrder: ['乳製品', '野菜'],
    items: [
      { item: 'トマト', code: 'T2', category: '野菜', unit: '個', lotSize: '6', prevMonth: '4', qty: 2, unitPrice: 100, subtotal: 200 },
      { item: '=SUM(A1)', code: '-1', category: '乳製品', unit: '本', qty: null, unitPrice: null, subtotal: null },
      { item: 'トマト', code: 'X', qty: 9 },
      { item: '牛乳', category: '乳製品', qty: 0, unitPrice: 50, subtotal: 0 },
    ],
  }
  it('見出し・ジャンルの順（完了時の並び）・式の頭を消す・数の空・合計。改行は CRLF', async () => {
    const h = await fresh()
    const csv = h.exportSnapshotCSV(snap)
    expect(csv.split('\r\n')).toEqual([
      '日付,商品コード,品目名,カテゴリ,単位,入数,前月実績,数量,単価,在庫金額',
      '"2026-01-05","\'-1","\'=SUM(A1)","乳製品","本","","",,,',
      '"2026-01-05","","牛乳","乳製品","","","",0,50,0',
      '"2026-01-05","T2","トマト","野菜","個","6","4",2,100,200',
      '"2026-01-05","","【合計】","","","","",,,300',
    ])
  })
  it('並びを渡せばそちら。合計が無ければ合計の行は無い', async () => {
    const h = await fresh()
    const csv = h.exportSnapshotCSV({ ...snap, totalValue: null }, { categoryOrder: ['野菜', '乳製品'] })
    const lines = csv.split('\r\n')
    expect(lines[1]).toContain('トマト')
    expect(lines).toHaveLength(4)
  })
})

describe('リモートの版との比べ方', () => {
  const s = (extra) => ({ sessionId: 'S', date: '2026-01-01', savedAt: '2026-01-01T00:00:00.000Z', items: [{ item: 'a', qty: 1 }], ...extra })
  const qty = h => h.getSnapshotBySessionId('S').items[0].qty

  it('同じ版ならリモートを取る', async () => {
    const h = await fresh()
    h.applyRemoteHistory([s({ serverRevision: 3 })])
    h.applyRemoteHistory([s({ serverRevision: 3, items: [{ item: 'a', qty: 2 }] })])
    expect(qty(h)).toBe(2)
  })

  it('端末だけが版を持ち、リモートが持たない（古いサーバー）なら端末を保つ（時刻が新しくても）', async () => {
    const h = await fresh()
    h.applyRemoteHistory([s({ serverRevision: 3 })])
    h.applyRemoteHistory([s({ savedAt: '2030-01-01T00:00:00.000Z', items: [{ item: 'a', qty: 5 }] })])
    expect(qty(h)).toBe(1)
  })
})
