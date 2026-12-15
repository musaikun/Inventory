import { describe, it, expect } from 'vitest'
import { handleConfigPut, handleInventoryPut, handleHistoryPost, handleSessionComplete, handleRoomResult, handleOrderCreate, handleOrdersGet, handleOrderDelete, handleMovementCreate, handleMovementsGet, handleMovementDelete } from './storeHandler.js'


// 複数行まとめINSERT（`FROM parent p, (VALUES (?,?),(?,?)) v WHERE p.id = ? AND p.shop_code = ?`）の
// bind を行単位へ展開する。bind の並びは [SELECTリストの固定値…, 行ごとの値×N, 親id, 親shop]。
function _expandRows(s, bound, fieldNames) {
  // rowSize は VALUES の最初の1行の ? を数える（同じ形が行数ぶん並ぶため）
  // 品目の ID の表（json_each の副問い合わせ・ITEM-001）にも FROM があるので、VALUES の手前までの ? を数える
  const fromIdx = s.indexOf('(VALUES')
  const rowSize = ((s.match(/\(VALUES \(([^)]*)\)/)?.[1] ?? '').match(/\?/g) ?? []).length
  const prefix  = ((s.slice(0, fromIdx).match(/\?/g)) ?? []).length
  // claim guard（DATA-002 §3）が付く文は末尾が (id, shop, fingerprint) の3個になる
  const tail = s.includes('session_completions') ? 3 : 2
  const ownerId = bound[bound.length - tail]
  const ownerShop = bound[bound.length - tail + 1]
  const fixed   = bound.slice(0, prefix)
  const values  = bound.slice(prefix, bound.length - tail)
  const rows    = []
  for (let i = 0; i < values.length; i += rowSize) {
    const row = {}
    fieldNames.forEach((name, j) => { row[name] = values[i + j] })
    rows.push(row)
  }
  return { rows, fixed, ownerId, ownerShop }
}

// 書き込み系の最小モック（INSERT/UPDATE を success で返すだけ）
function createMockD1() {
  const lines = []
  const history = []
  const claims = []   // session_completions（migration 0016）
  const sessions = [{ id: 'sess-001', shop_code: 'ABCDEF', status: 'active' }]

  function prepare(sql) {
    const s = sql.replace(/\s+/g, ' ').trim()
    let bound = []
    const stmt = {
      bind(...a) { bound = a; return stmt },
      async run() {
        let changes = 0
        // 「この要求が勝者である」claim（DATA-002 再レビュー §3）。
        // PRIMARY KEY(shop_code, session_id) と `status <> 'completed'` で1要求しか取れない。
        const hasClaim = (shop, sid) => claims.some(c => c.shop_code === shop && c.session_id === sid)
        if (s.startsWith('INSERT INTO session_completions')) {
          const [shop, sid, fingerprint] = bound
          const target = sessions.find(x => x.id === sid && x.shop_code === shop)
          if (target && target.status !== 'completed' && !hasClaim(shop, sid)) {
            claims.push({ shop_code: shop, session_id: sid, fingerprint })
            changes = 1
          }
          return { success: true, results: [], meta: { changes } }
        }
        if (s.startsWith('DELETE FROM inventory_lines')) {
          const [sessionId, shop] = bound
          if (!s.includes('session_completions') || hasClaim(shop, sessionId)) {
            for (let i = lines.length - 1; i >= 0; i--) {
              if (lines[i].session_id === sessionId && lines[i].shop_code === shop) {
                lines.splice(i, 1)
                changes++
              }
            }
          }
        } else if (s.startsWith('INSERT INTO store_history')) {
          // 存在条件つき INSERT ... SELECT。claim guard 付きは末尾に fingerprint が入る。
          const tail = s.includes('session_completions') ? 1 : 0
          const sid  = bound[bound.length - 2 - tail]
          const shop = bound[bound.length - 1 - tail]
          if (sessions.some(x => x.id === sid && x.shop_code === shop) &&
              (tail === 0 || hasClaim(shop, sid))) {
            const rev = Math.max(0, ...history.filter(x => x.shop_code === shop).map(x => x.revision)) + 1
            const row = {
              shop_code: shop, session_id: sid, snapshot_date: bound[0], snapshot_json: bound[1],
              created_at: bound[2], updated_at: bound[3], revision: rev,
            }
            const at = history.findIndex(x => x.session_id === sid && x.shop_code === shop)
            if (at >= 0) history[at] = { ...history[at], ...row }
            else history.push(row)
            changes = 1
          }
        } else if (s.startsWith('INSERT INTO inventory_lines')) {
          const { rows, fixed, ownerId, ownerShop } =
            _expandRows(s, bound, ['item_name', 'qty', 'unit', 'unit_price', 'line_value'])
          if (sessions.some(x => x.id === ownerId && x.shop_code === ownerShop) &&
              (!s.includes('session_completions') || hasClaim(ownerShop, ownerId))) {
            for (const r of rows) {
              lines.push({ session_id: ownerId, shop_code: ownerShop, taken_at: fixed[0], ...r })
              changes++
            }
          }
        } else if (s.startsWith('UPDATE sessions')) {
          const [, itemCount, totalValue, id, shop] = bound
          const target = sessions.find(x => x.id === id && x.shop_code === shop)
          if (target && (!s.includes('session_completions') || hasClaim(shop, id))) {
            Object.assign(target, { status: 'completed', item_count: itemCount, total_value: totalValue })
            changes = 1
          }
        } else if (s.startsWith('SELECT revision')) {
          // revision の読み戻しは write と同じ batch に入る（DATA-002 §5）。
          const [shop, sid] = bound
          const row = history.find(x => x.shop_code === shop && x.session_id === sid)
          return { success: true, results: row ? [row] : [], meta: { changes: 0 } }
        } else if (s.startsWith('INSERT INTO store_inventory') || s.startsWith('UPDATE store_inventory')) {
          changes = 1
        }
        return { success: true, meta: { changes } }
      },
      async first() {
        if (s.includes('FROM sessions WHERE id')) {
          const [id, shop] = bound
          return sessions.find(x =>
            x.id === id && (s.includes('shop_code = ?') ? x.shop_code === shop : true)
          ) ?? null
        }
        if (s.includes('FROM session_completions')) {
          const [shop, sid] = bound
          const c = claims.find(x => x.shop_code === shop && x.session_id === sid)
          return c ? { ...c, type: 'stock', taken_at: null, item_count: 0, total_value: null } : null
        }
        if (s.includes('FROM store_history')) {
          const [shop, sid] = bound
          return history.find(x => x.shop_code === shop && x.session_id === sid) ?? null
        }
        return null
      },
      async all() {
        if (s.includes('FROM store_history')) {
          const [shop, sid] = bound
          const row = history.find(x => x.shop_code === shop && x.session_id === sid)
          return { results: row ? [row] : [] }
        }
        return { results: [] }
      },
    }
    return stmt
  }

  // D1 の batch は1トランザクション。failAt で部分失敗を注入し、巻き戻りを再現する。
  let failAt = null
  async function batch(stmts) {
    const before = {
      lines: lines.map(l => ({ ...l })),
      sessions: sessions.map(x => ({ ...x })),
      history: history.map(x => ({ ...x })),
      claims: claims.map(x => ({ ...x })),
    }
    const results = []
    for (let i = 0; i < stmts.length; i++) {
      if (failAt === i) {
        failAt = null
        lines.splice(0, lines.length, ...before.lines)
        sessions.splice(0, sessions.length, ...before.sessions)
        history.splice(0, history.length, ...before.history)
        claims.splice(0, claims.length, ...before.claims)
        throw new Error('D1_ERROR: injected failure')
      }
      results.push(await stmts[i].run())
    }
    return results
  }

  return { prepare, batch, _lines: lines, _sessions: sessions, _history: history, _failBatchAt(i) { failAt = i } }
}

describe('storeHandler ペイロードサイズ上限', () => {
  const code = 'ABCDEF'

  it('通常サイズの config は保存できる', async () => {
    const db  = createMockD1()
    const res = await handleConfigPut(db, code, { items: ['鶏もも', '玉ねぎ'], prices: { 鶏もも: 500 } })
    expect(res.ok).toBe(true)
  })

  it('巨大な config は 413 を返し保存しない', async () => {
    const db  = createMockD1()
    const res = await handleConfigPut(db, code, { blob: 'x'.repeat(1_600_000) })   // 設定は 1.5MB まで（CAP-001）
    expect(res._status).toBe(413)
  })

  it('通常サイズの inventory は保存できる', async () => {
    const db  = createMockD1()
    const res = await handleInventoryPut(db, code, { inventory: { 鶏もも: { qty: 5, unit: 'kg' } } })
    expect(res.ok).toBe(true)
  })

  it('巨大な inventory は 413 を返し保存しない', async () => {
    const db  = createMockD1()
    const res = await handleInventoryPut(db, code, { blob: 'x'.repeat(1_100_000) })
    expect(res._status).toBe(413)
  })

  it('巨大な history スナップショットは 413 を返し保存しない', async () => {
    const db  = createMockD1()
    const res = await handleHistoryPost(db, code, { date: '2026-06-11', blob: 'x'.repeat(1_100_000) })
    expect(res._status).toBe(413)
  })
})

describe('handleSessionComplete — inventory_lines 展開', () => {
  const code    = 'ABCDEF'
  const sessId  = 'sess-001'
  const takenAt = '2026-06-11'
  const inventory = {
    'コーヒー豆': { qty: 5,  unit: 'kg' },
    '牛乳':       { qty: 12, unit: '本' },
  }
  const prices = { 'コーヒー豆': 2000 }
  // 棚卸完了はスナップショット必須（第2セッション §1）。
  // DATA-002 §1 で「snapshot.items は inventory の全行を含むこと」も契約に加わった。
  const SNAP = {
    date: takenAt,
    items: [{ item: 'コーヒー豆', qty: 5, unit: 'kg' }, { item: '牛乳', qty: 12, unit: '本' }],
  }

  it('品目数分の inventory_lines が挿入される', async () => {
    const db  = createMockD1()
    const res = await handleSessionComplete(db, code, sessId, { inventory, prices, takenAt, snapshot: SNAP })
    expect(res.ok).toBe(true)
    expect(db._lines).toHaveLength(2)
  })

  it('単価あり品目の line_value が正しく計算される', async () => {
    const db  = createMockD1()
    await handleSessionComplete(db, code, sessId, { inventory, prices, takenAt, snapshot: SNAP })
    const coffee = db._lines.find(l => l.item_name === 'コーヒー豆')
    expect(coffee.unit_price).toBe(2000)
    expect(coffee.line_value).toBe(10000)
  })

  it('単価なし品目の unit_price・line_value が null になる', async () => {
    const db  = createMockD1()
    await handleSessionComplete(db, code, sessId, { inventory, prices, takenAt, snapshot: SNAP })
    const milk = db._lines.find(l => l.item_name === '牛乳')
    expect(milk.unit_price).toBeNull()
    expect(milk.line_value).toBeNull()
  })

  it('存在しないセッションIDは 404 を返す', async () => {
    const db  = createMockD1()
    const res = await handleSessionComplete(db, code, 'no-such-id', { inventory, prices, takenAt, snapshot: SNAP })
    expect(res._status).toBe(404)
  })
})

// ── 完了後ゲスト閲覧（handleRoomResult）────────────────────────────────────────
// データ源は store_history スナップショットのみ（sessions テーブルには依存しない）
function createResultMockD1(snapshots = [], storeConfig = null) {
  function prepare(sql) {
    const s = sql.replace(/\s+/g, ' ').trim()
    let bound = []
    const stmt = {
      bind(...v) { bound = v; return stmt },
      // 実装は (shop_code, session_id) の UNIQUE index で1件だけ引く。
      // mock も同じ絞り込みにする（全件返すと「該当が無い」経路を検証できない）。
      async first() {
        if (s.includes('FROM store_configs')) return storeConfig ? { config_json: JSON.stringify(storeConfig) } : null
        if (s.includes('FROM store_history') && s.includes('session_id = ?')) {
          const [, sid] = bound
          const snap = snapshots.find(x => x.sessionId === sid)
          return snap ? { snapshot_json: JSON.stringify(snap) } : null
        }
        return null
      },
      // 前回比較の候補（同じ店舗の他の記録。日付の新しい順・件数上限）
      async all() {
        if (s.includes('FROM store_history') && s.includes('snapshot_date <= ?')) {
          const [, date, sid, limit] = bound
          const rows = snapshots
            .filter(x => x.sessionId !== sid && (x.date ?? '') <= date)
            .sort((a, b) => String(b.date).localeCompare(String(a.date)))
            .slice(0, limit)
            .map(x => ({ snapshot_json: JSON.stringify(x) }))
          return { results: rows }
        }
        return { results: [] }
      },
    }
    return stmt
  }
  return { prepare }
}

describe('handleRoomResult — 完了後ゲスト閲覧', () => {
  const code   = 'ABCDEF'
  const sid    = 'sess-xyz'
  const recent = new Date(Date.now() - 60_000).toISOString()        // 1分前完了
  const old    = new Date(Date.now() - 5 * 86400_000).toISOString() // 5日前完了
  const newer  = new Date(Date.now() - 30_000).toISOString()        // 30秒前完了（より新しい）

  const fullSnapshot = (savedAt) => ({
    sessionId: sid,
    date: '2026-06-30',
    savedAt,
    items: [
      { item: '鶏もも', qty: 5, unit: 'kg', unitPrice: 500, subtotal: 2500, code: 'A01', flagged: false, category: '肉' },
    ],
    totalValue: 2500,
    participants: [{ name: '田中', items: [{ item: '鶏もも', qty: 5, unit: 'kg', subtotal: 2500, at: 1_700_000_000_000 }], totalValue: 2500 }],
    auditLog: [{ id: 'e1', ingredient: '鶏もも', action: 'new', delta: 5, totalQty: 5, unit: 'kg', enteredBy: '田中', enteredById: 'd1', timestamp: Date.now() }],
  })

  it('セッションIDが無ければ 400', async () => {
    const res = await handleRoomResult(createResultMockD1(), code, '')
    expect(res._status).toBe(400)
  })

  it('該当スナップショットが無ければ 404', async () => {
    const db  = createResultMockD1([{ sessionId: 'other', savedAt: recent, date: '2026-06-30' }])
    const res = await handleRoomResult(db, code, sid)
    expect(res._status).toBe(404)
  })

  it('完了から3日を超えると 410', async () => {
    const db  = createResultMockD1([{ sessionId: sid, savedAt: old, date: '2026-06-25' }])
    const res = await handleRoomResult(db, code, sid)
    expect(res._status).toBe(410)
  })

  // やり直し（同じ日に取り直す・複数回完了する）で、配ったリンクが即死しない。
  // 以前は「より新しい完了があれば 410」にしていたが、共有相手からは理由が分からず
  // 壊れたリンクにしか見えないため外した。範囲は完了からの経過時間だけで決める。
  it('あとから別の棚卸が完了しても、そのリンクは閲覧できる', async () => {
    const db  = createResultMockD1([
      { ...fullSnapshot(recent), date: '2026-06-29' },
      { sessionId: 'sess-new', savedAt: newer, date: '2026-06-30' },
    ])
    const res = await handleRoomResult(db, code, sid)
    expect(res._status).toBeUndefined()
    expect(res.result.sessionId).toBe(sid)
  })

  // 金額も返す（User指示 2026-09-30：閲覧用のレポートを履歴のレポートと同等に）
  it('閲覧可能なら、金額を含むレポート用の結果を返す', async () => {
    const db  = createResultMockD1([fullSnapshot(recent)])
    const res = await handleRoomResult(db, code, sid)
    expect(res._status).toBeUndefined()
    expect(res.result.sessionId).toBe(sid)
    const item = res.result.items[0]
    expect(item.qty).toBe(5)
    expect(item.unit).toBe('kg')
    expect(item.unitPrice).toBe(500)
    expect(item.subtotal).toBe(2500)
    expect(res.result.totalValue).toBe(2500)
    expect(res.result.participants[0].totalValue).toBe(2500)
    expect(res.result.participants[0].items[0].at).toBe(1_700_000_000_000)
    expect(res.result.auditLog[0].enteredBy).toBe('田中')
    expect(res.result.auditLog[0].action).toBe('new')
  })

  it('店舗のいまのホームの並び（分類コード順・コード無しは五十音）を返す', async () => {
    const cfg = {
      categories: { a: 'ビール', b: 'コーヒー豆', c: 'パスタ', d: '雑貨' },
      categoryCodes: { 'コーヒー豆': 1, 'パスタ': 6, 'ビール': 11 },
      axisGroupsA: ['冷蔵庫', '棚'],
    }
    const res = await handleRoomResult(createResultMockD1([fullSnapshot(recent)], cfg), code, sid)
    expect(res.result.homeLayout.categoryOrder).toEqual(['コーヒー豆', 'パスタ', 'ビール', '雑貨'])
    expect(res.result.homeLayout.axisGroupsA).toEqual(['冷蔵庫', '棚'])
  })

  it('前回比較の候補（この棚卸より前の記録）を数件だけ返す', async () => {
    const prev  = { sessionId: 'p1', date: '2026-06-01', savedAt: recent, totalValue: 2000, items: [{ item: '鶏もも', qty: 4, unit: 'kg', unitPrice: 500, subtotal: 2000 }] }
    const later = { sessionId: 'p2', date: '2026-07-10', savedAt: recent, items: [] }
    const res = await handleRoomResult(createResultMockD1([fullSnapshot(recent), prev, later]), code, sid)
    expect(res.result.prevCandidates.map(p => p.sessionId)).toEqual(['p1'])
    expect(res.result.prevCandidates[0].items[0]).toEqual({ item: '鶏もも', qty: 4, unit: 'kg', subtotal: 2000 })
  })

  it('ホームと同じ並び・振り分けで見せるための情報を渡す（金額ではない）', async () => {
    const snap = {
      ...fullSnapshot(recent),
      items: [{ ...fullSnapshot(recent).items[0], tagA: '冷蔵庫|棚', tagB: '' }],
      axisNames: ['保管場所', ''],
      categoryOrder: ['野菜', '肉'],
      axisGroupsA: ['棚', '冷蔵庫'],
    }
    const res = await handleRoomResult(createResultMockD1([snap]), code, sid)
    expect(res.result.items[0].tagA).toBe('冷蔵庫|棚')
    expect(res.result.axisNames).toEqual(['保管場所', ''])
    expect(res.result.categoryOrder).toEqual(['野菜', '肉'])
    expect(res.result.axisGroupsA).toEqual(['棚', '冷蔵庫'])
    expect(res.result.axisGroupsB).toEqual([])
  })
})

// ── 発注（handleOrderCreate / handleOrdersGet / handleOrderDelete）─────────────
function createOrdersMockD1() {
  const orders = []
  const orderLines = []
  let hideOwnerOnce = false

  function prepare(sql) {
    const s = sql.replace(/\s+/g, ' ').trim()
    let bound = []
    const stmt = {
      bind(...a) { bound = a; return stmt },
      async run() {
        let changes = 0
        if (s.startsWith('DELETE FROM order_lines WHERE order_id')) {
          const [orderId, shop] = bound
          for (let i = orderLines.length - 1; i >= 0; i--) {
            if (orderLines[i].order_id === orderId && orderLines[i].shop_code === shop) {
              orderLines.splice(i, 1)
              changes++
            }
          }
        } else if (s.startsWith('DELETE FROM orders WHERE id')) {
          const [id, shop] = bound
          const i = orders.findIndex(o => o.id === id && o.shop_code === shop)
          if (i >= 0) { orders.splice(i, 1); changes = 1 }
        } else if (s.startsWith('INSERT INTO orders')) {
          const [id, shop_code, order_date, supplier, axis, session_id, saved_at] = bound
          const existing = orders.find(o => o.id === id)
          if (existing) {
            const ownerCondition = s.includes('WHERE orders.shop_code = excluded.shop_code')
            if (!ownerCondition || existing.shop_code === shop_code) {
              Object.assign(existing, { order_date, supplier, axis })
              changes = 1
            }
          } else {
            orders.push({ id, shop_code, order_date, supplier, axis, session_id, saved_at })
            changes = 1
          }
        } else if (s.startsWith('INSERT INTO order_lines')) {
          const { rows, fixed, ownerId, ownerShop } =
            _expandRows(s, bound, ['item', 'qty', 'unit', 'stock', 'lot', 'post_stock', 'excluded'])
          if (orders.some(o => o.id === ownerId && o.shop_code === ownerShop)) {
            for (const r of rows) {
              orderLines.push({ order_id: ownerId, shop_code: ownerShop, order_date: fixed[0], ...r })
              changes++
            }
          }
        }
        return { success: true, meta: { changes } }
      },
      async first() {
        if (s.startsWith('SELECT shop_code FROM orders WHERE id')) {
          if (hideOwnerOnce) { hideOwnerOnce = false; return null }
          const order = orders.find(o => o.id === bound[0])
          return order ? { shop_code: order.shop_code } : null
        }
        return null
      },
      async all() {
        if (s.startsWith('SELECT id, order_date, supplier, axis, session_id, saved_at FROM orders')) {
          const [shop, since] = bound
          const rows = orders
            .filter(o => o.shop_code === shop && o.order_date >= since)
            .sort((a, b) => b.order_date.localeCompare(a.order_date))
            .map(o => ({ id: o.id, order_date: o.order_date, supplier: o.supplier, axis: o.axis, session_id: o.session_id, saved_at: o.saved_at }))
          return { results: rows }
        }
        if (s.startsWith('SELECT order_id, item, qty, unit, stock, lot, post_stock, excluded FROM order_lines')) {
          const [shop, since] = bound
          const rows = orderLines
            .filter(l => l.shop_code === shop && l.order_date >= since)
            .map(l => ({ order_id: l.order_id, item: l.item, qty: l.qty, unit: l.unit, stock: l.stock, lot: l.lot, post_stock: l.post_stock, excluded: l.excluded }))
          return { results: rows }
        }
        return { results: [] }
      },
    }
    return stmt
  }
  // D1 の batch は1トランザクション。failAt を指定すると、そのindexで例外を投げ、
  // それまでに適用した変更を巻き戻す（部分失敗の注入用）。
  let failAt = null
  async function batch(stmts) {
    const before = { orders: orders.map(o => ({ ...o })), lines: orderLines.map(l => ({ ...l })) }
    const results = []
    for (let i = 0; i < stmts.length; i++) {
      if (failAt === i) {
        failAt = null
        orders.splice(0, orders.length, ...before.orders)
        orderLines.splice(0, orderLines.length, ...before.lines)
        throw new Error('D1_ERROR: injected failure')
      }
      results.push(await stmts[i].run())
    }
    return results
  }

  return {
    prepare,
    batch,
    _orders: orders,
    _lines: orderLines,
    _hideOwnerOnce() { hideOwnerOnce = true },
    _failBatchAt(i) { failAt = i },
  }
}

describe('発注 API（orders）', () => {
  const code = 'ABCDEF'
  const rec = {
    id: 'o_1', date: '2026-07-06', supplier: '八百屋', axis: '仕入先', sessionId: 's1', savedAt: '2026-07-06T10:00:00Z',
    lines: [
      { item: 'トマト', qty: 1, unit: 'ケース', stock: 8, lot: 12, postStock: 20 },
      { item: 'レタス', qty: 0, unit: '玉', stock: 5, lot: 1, postStock: 5 },
    ],
  }

  it('発注を保存し、GET で往復できる', async () => {
    const db = createOrdersMockD1()
    const res = await handleOrderCreate(db, code, rec)
    expect(res.ok).toBe(true)
    expect(res.id).toBe('o_1')

    const got = await handleOrdersGet(db, code, 400)
    expect(got).toHaveLength(1)
    expect(got[0].id).toBe('o_1')
    expect(got[0].lines).toHaveLength(2)
    const tomato = got[0].lines.find(l => l.item === 'トマト')
    expect(tomato.postStock).toBe(20)
    expect(tomato.lot).toBe(12)
    expect(tomato.excluded).toBe(false)
  })

  it('有効な発注行が無ければ 400', async () => {
    const db = createOrdersMockD1()
    const res = await handleOrderCreate(db, code, { id: 'o_x', lines: [{ item: '', qty: 1 }] })
    expect(res._status).toBe(400)
  })

  it('同一 id の再送は冪等（行が二重にならない）', async () => {
    const db = createOrdersMockD1()
    await handleOrderCreate(db, code, rec)
    await handleOrderCreate(db, code, rec)
    const got = await handleOrdersGet(db, code, 400)
    expect(got).toHaveLength(1)
    expect(got[0].lines).toHaveLength(2)
  })

  it('LOT 未指定は 1 に正規化される', async () => {
    const db = createOrdersMockD1()
    await handleOrderCreate(db, code, { id: 'o_2', date: '2026-07-06', lines: [{ item: 'ネギ', qty: 3 }] })
    const got = await handleOrdersGet(db, code, 400)
    expect(got[0].lines[0].lot).toBe(1)
  })

  it('巨大な発注は 413', async () => {
    const db = createOrdersMockD1()
    const res = await handleOrderCreate(db, code, { id: 'o_big', lines: [{ item: 'x', qty: 1, unit: 'y'.repeat(1_100_000) }] })
    expect(res._status).toBe(413)
  })

  it('削除でヘッダと明細が消える', async () => {
    const db = createOrdersMockD1()
    await handleOrderCreate(db, code, rec)
    await handleOrderDelete(db, code, 'o_1')
    const got = await handleOrdersGet(db, code, 400)
    expect(got).toHaveLength(0)
    expect(db._lines).toHaveLength(0)
  })

  it('SEC-002: 他店の order id へのPOSTは409で拒否し、ヘッダと明細を変更しない', async () => {
    const db = createOrdersMockD1()
    await handleOrderCreate(db, code, rec)

    const res = await handleOrderCreate(db, 'ZZZZZZ', {
      id: 'o_1',
      date: '2099-01-01',
      supplier: '改竄先',
      axis: '不正',
      lines: [{ item: '不正品', qty: 99 }],
    })

    expect(res._status).toBe(409)
    const original = await handleOrdersGet(db, code, 400)
    expect(original).toHaveLength(1)
    expect(original[0].supplier).toBe('八百屋')
    expect(original[0].lines).toHaveLength(2)
    expect(await handleOrdersGet(db, 'ZZZZZZ', 400)).toHaveLength(0)
  })

  it('SEC-002: owner事前確認後の競合でも条件付きupsertが越境更新を拒否する', async () => {
    const db = createOrdersMockD1()
    await handleOrderCreate(db, code, rec)
    db._hideOwnerOnce() // owner SELECT直後に他店行が現れた競合を模擬

    const res = await handleOrderCreate(db, 'ZZZZZZ', {
      id: 'o_1', date: '2099-01-01', supplier: '競合改竄', lines: [{ item: '不正品', qty: 1 }],
    })

    expect(res._status).toBe(409)
    expect(db._orders[0].shop_code).toBe(code)
    expect(db._orders[0].supplier).toBe('八百屋')
    expect(db._lines).toHaveLength(2)
  })

  it('SEC-002: 同じ店舗の既存id再送は更新できる', async () => {
    const db = createOrdersMockD1()
    await handleOrderCreate(db, code, rec)

    const res = await handleOrderCreate(db, code, {
      ...rec,
      supplier: '青果市場',
      lines: [{ item: 'トマト', qty: 3, unit: '箱' }],
    })

    expect(res.ok).toBe(true)
    const got = await handleOrdersGet(db, code, 400)
    expect(got[0].supplier).toBe('青果市場')
    expect(got[0].lines).toHaveLength(1)
  })

  it('SEC-002: 他店からのDELETEは404で拒否し、所有店舗のデータを残す', async () => {
    const db = createOrdersMockD1()
    await handleOrderCreate(db, code, rec)

    const res = await handleOrderDelete(db, 'ZZZZZZ', 'o_1')

    expect(res._status).toBe(404)
    expect(await handleOrdersGet(db, code, 400)).toHaveLength(1)
    expect(db._lines).toHaveLength(2)
  })
})

// ── 入出庫（handleMovementCreate / handleMovementsGet / handleMovementDelete）───
function createMovementsMockD1() {
  const movements = []
  const moveLines = []

  function prepare(sql) {
    const s = sql.replace(/\s+/g, ' ').trim()
    let bound = []
    const stmt = {
      bind(...a) { bound = a; return stmt },
      async run() {
        let changes = 0
        if (s.startsWith('DELETE FROM movement_lines WHERE movement_id')) {
          const [moveId, shop] = bound
          for (let i = moveLines.length - 1; i >= 0; i--) {
            if (moveLines[i].movement_id === moveId && moveLines[i].shop_code === shop) {
              moveLines.splice(i, 1)
              changes++
            }
          }
        } else if (s.startsWith('DELETE FROM movements WHERE id')) {
          const [id, shop] = bound
          const i = movements.findIndex(m => m.id === id && m.shop_code === shop)
          if (i >= 0) { movements.splice(i, 1); changes = 1 }
        } else if (s.startsWith('INSERT INTO movements')) {
          const [id, shop_code, move_date, type, note, order_id, saved_at, deleted_at = null, created_by = ''] = bound
          const existing = movements.find(m => m.id === id)
          if (existing) {
            const ownerCondition = s.includes('WHERE movements.shop_code = excluded.shop_code')
            if (!ownerCondition || existing.shop_code === shop_code) {
              Object.assign(existing, { move_date, type, note, order_id, deleted_at, created_by: created_by || existing.created_by })
              changes = 1
            }
          } else {
            movements.push({ id, shop_code, move_date, type, note, order_id, saved_at, deleted_at, created_by })
            changes = 1
          }
        } else if (s.startsWith('INSERT INTO movement_lines')) {
          const { rows, fixed, ownerId, ownerShop } =
            _expandRows(s, bound, ['item', 'qty', 'unit', 'lot_date', 'lot_kind'])
          if (movements.some(m => m.id === ownerId && m.shop_code === ownerShop)) {
            for (const r of rows) {
              moveLines.push({ movement_id: ownerId, shop_code: ownerShop, move_date: fixed[0], ...r })
              changes++
            }
          }
        }
        return { success: true, meta: { changes } }
      },
      async first() {
        if (s.startsWith('SELECT shop_code FROM movements WHERE id') || s.startsWith('SELECT shop_code, deleted_at FROM movements WHERE id')) {
          const [id] = bound
          const m = movements.find(mv => mv.id === id)
          return m ? { shop_code: m.shop_code, deleted_at: m.deleted_at ?? null } : null
        }
        return null
      },
      async all() {
        if (s.startsWith('SELECT id, move_date, type, note, order_id, saved_at')) {
          const [shop, since] = bound
          const rows = movements
            .filter(m => m.shop_code === shop && m.move_date >= since)
            .sort((a, b) => b.move_date.localeCompare(a.move_date))
            .map(m => ({ id: m.id, move_date: m.move_date, type: m.type, note: m.note, order_id: m.order_id, saved_at: m.saved_at, deleted_at: m.deleted_at ?? null, created_by: m.created_by ?? '' }))
          return { results: rows }
        }
        if (s.startsWith('SELECT movement_id, item, qty, unit, lot_date, lot_kind FROM movement_lines')) {
          const [shop, since] = bound
          const rows = moveLines
            .filter(l => l.shop_code === shop && l.move_date >= since)
            .map(l => ({ movement_id: l.movement_id, item: l.item, qty: l.qty, unit: l.unit, lot_date: l.lot_date ?? null, lot_kind: l.lot_kind ?? null }))
          return { results: rows }
        }
        return { results: [] }
      },
    }
    return stmt
  }
  // D1 の batch は1トランザクション。failAt で部分失敗を注入し、巻き戻りを再現する。
  let failAt = null
  async function batch(stmts) {
    const before = { moves: movements.map(m => ({ ...m })), lines: moveLines.map(l => ({ ...l })) }
    const out = []
    for (let i = 0; i < stmts.length; i++) {
      if (failAt === i) {
        failAt = null
        movements.splice(0, movements.length, ...before.moves)
        moveLines.splice(0, moveLines.length, ...before.lines)
        throw new Error('D1_ERROR: injected failure')
      }
      out.push(await stmts[i].run())
    }
    return out
  }
  return { prepare, batch, _movements: movements, _lines: moveLines, _failBatchAt(i) { failAt = i } }
}

describe('入出庫の取り消しと元に戻す（migration 0019）', () => {
  const code = 'ABCDEF'
  const rec = { id: 'm_v', date: '2026-10-03', type: 'out', savedAt: '2026-10-03T01:00:00Z', by: '山田', lines: [{ item: '豆', qty: 2, unit: 'p' }] }

  it('取り消しは記録を残して印を付け、登録した人も返す', async () => {
    const db = createMovementsMockD1()
    await handleMovementCreate(db, code, rec)
    let got = await handleMovementsGet(db, code, 400)
    expect(got[0].by).toBe('山田')
    expect(got[0].deletedAt).toBeNull()
    expect((await handleMovementCreate(db, code, { ...rec, deletedAt: '2026-10-03T02:00:00Z' })).ok).toBe(true)
    got = await handleMovementsGet(db, code, 400)
    expect(got).toHaveLength(1)
    expect(got[0].deletedAt).toBeTruthy()
    expect(got[0].lines).toHaveLength(1)
    expect(got[0].by).toBe('山田')
  })

  it('24時間以内なら元に戻せる・過ぎたら 409', async () => {
    const db = createMovementsMockD1()
    await handleMovementCreate(db, code, { ...rec, deletedAt: 'x' })
    expect((await handleMovementCreate(db, code, { ...rec, deletedAt: null })).ok).toBe(true)
    expect((await handleMovementsGet(db, code, 400))[0].deletedAt).toBeNull()

    await handleMovementCreate(db, code, { ...rec, deletedAt: 'x' })
    const realNow = Date.now
    Date.now = () => realNow() + 25 * 3600_000
    try {
      const res = await handleMovementCreate(db, code, { ...rec, deletedAt: null })
      expect(res._status).toBe(409)
      expect(res.code).toBe('restore_expired')
    } finally { Date.now = realNow }
  })
})

describe('入出庫 API（movements）', () => {
  const code = 'ABCDEF'
  const rec = {
    id: 'm_1', date: '2026-07-06', type: 'in', note: '火曜納品分', orderId: 'o_1', savedAt: '2026-07-06T10:00:00Z',
    lines: [
      { item: 'トマト', qty: 12, unit: '個' },
      { item: 'レタス', qty: 3, unit: '玉' },
    ],
  }

  it('入庫を保存し、GET で往復できる（発注紐付けを保持）', async () => {
    const db = createMovementsMockD1()
    const res = await handleMovementCreate(db, code, rec)
    expect(res.ok).toBe(true)
    expect(res.id).toBe('m_1')

    const got = await handleMovementsGet(db, code, 400)
    expect(got).toHaveLength(1)
    expect(got[0].id).toBe('m_1')
    expect(got[0].type).toBe('in')
    expect(got[0].orderId).toBe('o_1')
    expect(got[0].lines).toHaveLength(2)
    expect(got[0].lines.find(l => l.item === 'トマト').qty).toBe(12)
  })

  it('入庫の日付（期限・買った日）を行ごとに保存して返す（migration 0034）', async () => {
    const db = createMovementsMockD1()
    await handleMovementCreate(db, code, { id: 'm_lot', date: '2026-10-27', type: 'in', lines: [
      { item: '牛乳', qty: 3, unit: '本', lotDate: '2026-11-02', lotKind: 'exp' },
      { item: '米', qty: 1, unit: '袋', lotDate: '2026-10-27', lotKind: '?' },
      { item: '塩', qty: 1, unit: '袋' },
    ] })
    const lines = (await handleMovementsGet(db, code, 400))[0].lines
    expect(lines.find(l => l.item === '牛乳')).toMatchObject({ lotDate: '2026-11-02', lotKind: 'exp' })
    expect(lines.find(l => l.item === '米')).toMatchObject({ lotDate: '2026-10-27', lotKind: 'buy' })
    expect(lines.find(l => l.item === '塩').lotDate).toBeUndefined()
  })

  it('入庫の日付が崩れていたら 400・出庫の日付は捨てる', async () => {
    const db = createMovementsMockD1()
    const bad = await handleMovementCreate(db, code, { id: 'm_bad', type: 'in', lines: [{ item: '牛乳', qty: 1, lotDate: '11/2', lotKind: 'exp' }] })
    expect(bad._status).toBe(400)
    await handleMovementCreate(db, code, { id: 'm_o', type: 'out', lines: [{ item: '牛乳', qty: 1, lotDate: '2026-11-02', lotKind: 'exp' }] })
    expect((await handleMovementsGet(db, code, 400))[0].lines[0].lotDate).toBeUndefined()
  })

  it('出庫は発注紐付け（orderId）を持たない', async () => {
    const db = createMovementsMockD1()
    await handleMovementCreate(db, code, { id: 'm_out', date: '2026-07-06', type: 'out', orderId: 'o_9', lines: [{ item: '廃棄', qty: 2, unit: '個' }] })
    const got = await handleMovementsGet(db, code, 400)
    expect(got[0].type).toBe('out')
    expect(got[0].orderId).toBe(null)
  })

  it('有効な入出庫行が無ければ 400（qty<=0 は除外）', async () => {
    const db = createMovementsMockD1()
    const res = await handleMovementCreate(db, code, { id: 'm_x', lines: [{ item: 'トマト', qty: 0 }] })
    expect(res._status).toBe(400)
  })

  it('同一 id の再送は冪等（行が二重にならない）', async () => {
    const db = createMovementsMockD1()
    await handleMovementCreate(db, code, rec)
    await handleMovementCreate(db, code, rec)
    const got = await handleMovementsGet(db, code, 400)
    expect(got).toHaveLength(1)
    expect(got[0].lines).toHaveLength(2)
  })

  it('削除でヘッダと明細が消える', async () => {
    const db = createMovementsMockD1()
    await handleMovementCreate(db, code, rec)
    await handleMovementDelete(db, code, 'm_1')
    const got = await handleMovementsGet(db, code, 400)
    expect(got).toHaveLength(0)
    expect(db._lines).toHaveLength(0)
  })

  it('R5-01: 他店の movement id への POST は 409 で拒否し、他店データを書き換えない', async () => {
    const db = createMovementsMockD1()
    // A店が m_1 を保存
    await handleMovementCreate(db, code, rec)
    // B店が同じ id で上書きを試みる
    const res = await handleMovementCreate(db, 'ZZZZZZ', {
      id: 'm_1', date: '2099-01-01', type: 'out', note: '改竄', lines: [{ item: '不正', qty: 1 }],
    })
    expect(res._status).toBe(409)
    // A店のヘッダ・明細は無傷
    const got = await handleMovementsGet(db, code, 400)
    expect(got).toHaveLength(1)
    expect(got[0].type).toBe('in')
    expect(got[0].note).toBe('火曜納品分')
    expect(got[0].lines).toHaveLength(2)
    // B店から見ると存在しない（他店の明細も混入しない）
    expect(await handleMovementsGet(db, 'ZZZZZZ', 400)).toHaveLength(0)
  })
})

describe('品目マスタの一括削除に合わせて、完了していないセッションを消す', () => {
  function recDb(rows = [{ id: 's-active' }, { id: 's-discarded' }], { fail = false } = {}) {
    const batches = []
    const prepare = sql => {
      const s = sql.replace(/\s+/g, ' ').trim()
      const st = { sql: s, args: [], bind(...a) { st.args = a; return st }, all: async () => ({ results: rows }) }
      return st
    }
    return {
      batches, prepare,
      batch: async stmts => { if (fail) throw new Error('boom'); batches.push(stmts) ; return stmts.map(() => ({ meta: { changes: 1 } })) },
    }
  }

  it('中断中と取り戻せる破棄を関連の行ごと1つのトランザクションで消し、完了済みには触れない', async () => {
    const { handlePurgeUnfinished } = await import('./storeHandler.js')
    const db = recDb()
    const r = await handlePurgeUnfinished(db, 'ABCDEF')
    expect(r).toEqual({ ok: true, sessionIds: ['s-active', 's-discarded'] })
    expect(db.batches).toHaveLength(1)
    const stmts = db.batches[0]
    for (const t of ['inventory_lines', 'store_history', 'import_batch_requests', 'session_completions', 'session_audit', 'discarded_sessions', 'store_inventory', 'sessions']) {
      expect(stmts.some(s => s.sql.startsWith(`DELETE FROM ${t} `)), t).toBe(true)
    }
    for (const s of stmts) {
      expect(s.args.every(a => a === 'ABCDEF'), s.sql).toBe(true)      // 他店舗に触れない
      if (/^DELETE FROM (sessions|inventory_lines|store_history|session_audit|session_completions|import_batch_requests) /.test(s.sql)) {
        expect(s.sql).toContain("status <> 'completed'")                 // 完了済みは残す
        expect(s.sql).toContain('reopened_at IS NULL')                   // 再開中（完了の記録を持つ）も残す（migration 0039）
      }
      if (s.sql.startsWith('DELETE FROM store_inventory ')) expect(s.sql).toContain('reopened_at IS NOT NULL')
    }
  })

  it('書き込めなければ 503（端末は品目を消さずに止まる）', async () => {
    const { handlePurgeUnfinished } = await import('./storeHandler.js')
    const r = await handlePurgeUnfinished(recDb([], { fail: true }), 'ABCDEF')
    expect(r._status).toBe(503)
    expect(r.code).toBe('purge_failed')
  })
})

describe('カレンダーのやること（tasks・migration 0020）', () => {
  // tasks の1表だけを持つ小さな偽D1（このハンドラが使う SQL だけを解釈する）
  function taskDb(rows = []) {
    const table = new Map(rows.map(r => [r.id, { ...r }]))
    const prepare = sql => {
      const s = sql.replace(/\s+/g, ' ').trim()
      const st = { args: [], bind(...a) { st.args = a; return st } }
      st.first = async () => {
        if (s.startsWith('SELECT shop_code, updated_at FROM tasks WHERE id = ?')) {
          const r = table.get(st.args[0]); return r ? { shop_code: r.shop_code, updated_at: r.updated_at } : null
        }
        return null
      }
      st.run = async () => {
        if (s.startsWith('INSERT INTO tasks')) {
          const [id, shop, date, body, by, byId, createdAt, doneAt, doneBy, doneById, deletedAt, updatedAt] = st.args
          const cur = table.get(id)
          if (!cur) table.set(id, { id, shop_code: shop, task_date: date, body, created_by: by, created_by_id: byId, created_at: createdAt, done_at: doneAt, done_by: doneBy, done_by_id: doneById, deleted_at: deletedAt, updated_at: updatedAt })
          else if (cur.shop_code === shop && cur.updated_at <= updatedAt) {
            const keep = cur.done_at != null && doneAt != null   // 完了した人は前のまま
            Object.assign(cur, { task_date: date, body, done_at: doneAt, done_by: keep ? cur.done_by : doneBy, done_by_id: keep ? cur.done_by_id : doneById, deleted_at: deletedAt, updated_at: updatedAt })
          }
        }
        return { meta: { changes: 1 } }
      }
      st.all = async () => ({ results: [...table.values()].filter(r => r.shop_code === st.args[0]) })
      return st
    }
    return { prepare, table }
  }
  const base = { id: 't_1', date: '2026-10-04', text: '冷凍庫の霜取り', createdBy: '高木', createdById: 'dev-1', createdAt: '2026-10-04T01:00:00.000Z', updatedAt: '2026-10-04T01:00:00.000Z' }

  it('「いつか」（日付なし）も保存できる。日付の形が違うものは断る', async () => {
    const { handleTaskUpsert } = await import('./storeHandler.js')
    const db = taskDb()
    expect((await handleTaskUpsert(db, 'ABCDEF', { ...base, id: 't_s', date: '' })).ok).toBe(true)
    expect(db.table.get('t_s').task_date).toBe('')
    expect((await handleTaskUpsert(db, 'ABCDEF', { ...base, id: 't_x', date: '10/4' }))._status).toBe(400)
    expect((await handleTaskUpsert(db, 'ABCDEF', { ...base, id: 't_y', date: undefined }))._status).toBe(400)
  })

  it('新しく作ったときだけ created（通知の対象）。同じIDの変更は created にならない', async () => {
    const { handleTaskUpsert, handleTasksGet } = await import('./storeHandler.js')
    const db = taskDb()
    expect((await handleTaskUpsert(db, 'ABCDEF', base)).created).toBe(true)
    const r2 = await handleTaskUpsert(db, 'ABCDEF', { ...base, doneAt: '2026-10-04T02:00:00Z', doneBy: '山田', updatedAt: '2026-10-04T02:00:00Z' })
    expect(r2.created).toBe(false)
    const list = await handleTasksGet(db, 'ABCDEF')
    expect(list[0]).toMatchObject({ id: 't_1', text: '冷凍庫の霜取り', createdBy: '高木', doneBy: '山田' })
  })

  it('古い変更では上書きしない（新しい方を残す）', async () => {
    const { handleTaskUpsert } = await import('./storeHandler.js')
    const db = taskDb()
    await handleTaskUpsert(db, 'ABCDEF', { ...base, text: '新しい', updatedAt: '2026-10-04T05:00:00Z' })
    const r = await handleTaskUpsert(db, 'ABCDEF', { ...base, text: '古い', updatedAt: '2026-10-04T03:00:00Z' })
    expect(r.stale).toBe(true)
    expect(db.table.get('t_1').body).toBe('新しい')
  })

  it('他店舗のIDには触れない（存在も漏らさない）・中身が正しくなければ 400', async () => {
    const { handleTaskUpsert } = await import('./storeHandler.js')
    const db = taskDb([{ id: 't_1', shop_code: 'ZZZZZZ', body: 'x', updated_at: '2026-01-01T00:00:00Z' }])
    expect((await handleTaskUpsert(db, 'ABCDEF', base))._status).toBe(404)
    expect(db.table.get('t_1').body).toBe('x')
    expect((await handleTaskUpsert(taskDb(), 'ABCDEF', { ...base, text: '  ' }))._status).toBe(400)
    expect((await handleTaskUpsert(taskDb(), 'ABCDEF', { ...base, date: '10/4' }))._status).toBe(400)
    expect((await handleTaskUpsert(taskDb(), 'ABCDEF', { ...base, id: 'a b' }))._status).toBe(400)
  })

  it('消したものも返す（他の端末へ「消した」を届ける）。消して作ったものは created にしない', async () => {
    const { handleTaskUpsert, handleTasksGet } = await import('./storeHandler.js')
    const db = taskDb()
    const r = await handleTaskUpsert(db, 'ABCDEF', { ...base, deletedAt: '2026-10-04T01:00:00Z' })
    expect(r.created).toBe(false)
    expect((await handleTasksGet(db, 'ABCDEF'))[0].deletedAt).toBeTruthy()
  })
})
