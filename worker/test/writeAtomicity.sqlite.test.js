import { describe, it, expect } from 'vitest'
import { createD1, makeInventory, makeLines } from './d1Harness.js'
import {
  handleSessionComplete, handleOrderCreate, handleOrderDelete,
  handleMovementCreate, handleMovementDelete, handleAuditAppend,
} from '../src/storeHandler.js'
import { itemIdFor } from '../src/itemId.js'
import {
  MAX_LINES_PER_REQUEST, D1_MAX_BOUND_PARAMS, D1_QUERIES_PER_INVOCATION_FREE,
  INVENTORY_ROWS_PER_STATEMENT, ORDER_ROWS_PER_STATEMENT, MOVEMENT_ROWS_PER_STATEMENT,
} from '../src/constants.js'

// 全migrationを当てた実SQLite上で、書いたSQLがそのまま動くことを確かめる。
// 手製のSQL文字列モックでは、複数行まとめINSERTやJOINによる持ち主確認は検証できない。

const SHOP  = 'ABCDEF'
const OTHER = 'ZZZZZZ'
const SESS  = '11111111-1111-4111-8111-111111111111'

// 棚卸完了はスナップショット必須（第2セッション §1）。
// さらに DATA-002 §1 で、snapshot.items は **inventory の全行を含む**ことが契約になった
// （明細と食い違う履歴＝一覧に出るのに詳細が合わない状態を、API から作らせない）。
// sessionId / itemCount / totalValue は server 側が強制するので、ここでは指定しない。
// 棚卸日は takenAt ひとつで決まる（DATA-002 再レビュー §2）。snapshot.date を渡す場合は
// takenAt と一致していなければ 400 snapshot_date_mismatch。既定では date を入れない。
function snapFor(inventory, { sessionId = SESS, date = undefined, extra = [] } = {}) {
  return {
    ...(date === undefined ? {} : { date }), sessionId,
    items: [
      ...Object.entries(inventory ?? {}).map(([item, v]) => ({ item, qty: v?.qty, unit: v?.unit ?? '' })),
      ...extra,
    ],
  }
}

function setup() {
  const h = createD1()
  h.seedStore(SHOP, { sessionId: SESS })
  return h
}

describe('棚卸完了 — 実SQLiteでの原子性と冪等性', () => {
  it('明細と完了状態の両方が反映される', async () => {
    const h = setup()
    const res = await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: { 牛乳: { qty: 3, unit: '本' }, 砂糖: { qty: 2, unit: 'kg' } },
      prices: { 牛乳: 200 },
      snapshot: snapFor({ 牛乳: { qty: 3, unit: '本' }, 砂糖: { qty: 2, unit: 'kg' } }),
    })
    expect(res.ok).toBe(true)
    expect(h.rows('SELECT * FROM inventory_lines WHERE session_id = ?', SESS)).toHaveLength(2)
    expect(h.rows('SELECT status, item_count, total_value FROM sessions WHERE id = ?', SESS)[0])
      .toMatchObject({ status: 'completed', item_count: 2, total_value: 600 })
  })

  it('明細INSERTの途中で落ちると、完了状態も明細も残らない', async () => {
    const h = setup()
    h.failBatchAt(2)   // UPDATE sessions → DELETE lines の次
    const res = await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: makeInventory(40), prices: {}, snapshot: snapFor(makeInventory(40)),
    })
    expect(res._status).toBe(503)
    expect(res.retryable).toBe(true)
    expect(h.rows('SELECT * FROM inventory_lines')).toHaveLength(0)
    expect(h.rows('SELECT status FROM sessions WHERE id = ?', SESS)[0].status).toBe('active')
  })

  it('失敗後に同じ要求を送り直せば完了する（再試行可能）', async () => {
    const h = setup()
    h.failBatchAt(2)
    const body = { inventory: makeInventory(40), prices: {}, snapshot: snapFor(makeInventory(40)) }
    expect((await handleSessionComplete(h.db, SHOP, SESS, body))._status).toBe(503)
    expect((await handleSessionComplete(h.db, SHOP, SESS, body)).ok).toBe(true)
    expect(h.rows('SELECT * FROM inventory_lines')).toHaveLength(40)
  })

  it('同じ完了要求の再送で明細が重複しない（冪等）', async () => {
    const h = setup()
    const body = { inventory: makeInventory(30), prices: {}, snapshot: snapFor(makeInventory(30)) }
    await handleSessionComplete(h.db, SHOP, SESS, body)
    await handleSessionComplete(h.db, SHOP, SESS, body)
    expect(h.rows('SELECT * FROM inventory_lines')).toHaveLength(30)
  })

  // DATA-002 再レビュー §3: 確定できるのは最初の1要求だけ。
  // 内容の違う再送は 409 で、確定済みの明細を書き換えない
  // （旧契約では「貼り直して品目が減る」だったが、それは完了済みの上書きそのもの）。
  it('品目が減った再送は 409 で、確定済みの明細を残す', async () => {
    const h = setup()
    await handleSessionComplete(h.db, SHOP, SESS, { inventory: makeInventory(10), prices: {}, snapshot: snapFor(makeInventory(10)) })
    const res = await handleSessionComplete(h.db, SHOP, SESS, { inventory: { 牛乳: { qty: 1 } }, prices: {}, snapshot: snapFor({ 牛乳: { qty: 1 } }) })

    expect(res._status).toBe(409)
    expect(res.code).toBe('completion_intent_conflict')
    expect(h.rows('SELECT item_name FROM inventory_lines')).toHaveLength(10)
    expect(h.rows('SELECT item_name FROM inventory_lines').some(r => r.item_name === '牛乳')).toBe(false)
  })

  it('他店舗のsessionIdでは存在有無を漏らさず404、明細も作らない', async () => {
    const h = setup()
    h.seedStore(OTHER)
    const res = await handleSessionComplete(h.db, OTHER, SESS, { inventory: { 牛乳: { qty: 1 } }, prices: {}, snapshot: snapFor({ 牛乳: { qty: 1 } }) })
    expect(res._status).toBe(404)
    expect(res.error).toBe('セッションが見つかりません')
    expect(h.rows('SELECT * FROM inventory_lines')).toHaveLength(0)
  })

  it('存在しないsessionIdも同じ404（IDの実在を区別させない）', async () => {
    const h = setup()
    const missing = '22222222-2222-4222-8222-222222222222'
    const res = await handleSessionComplete(h.db, SHOP, missing, { inventory: { 牛乳: { qty: 1 } }, prices: {}, snapshot: snapFor({ 牛乳: { qty: 1 } }) })
    expect(res._status).toBe(404)
    expect(res.error).toBe('セッションが見つかりません')
  })
})

describe('数量の業務契約（DATA-001）', () => {
  it.each([
    ['NaN', NaN], ['Infinity', Infinity], ['-Infinity', -Infinity], ['文字列', 'あ'], ['負数', -1],
  ])('棚卸: %s の数量は400で拒否し、0へ丸めない', async (_label, qty) => {
    const h = setup()
    const res = await handleSessionComplete(h.db, SHOP, SESS, { inventory: { 牛乳: { qty } }, prices: {}, snapshot: snapFor({ 牛乳: { qty } }) })
    expect(res._status).toBe(400)
    expect(res.code).toBe('invalid_qty')
    expect(h.rows('SELECT * FROM inventory_lines')).toHaveLength(0)
    expect(h.rows('SELECT status FROM sessions WHERE id = ?', SESS)[0].status).toBe('active')
  })

  it('棚卸: 在庫0は正当な記録として保存する', async () => {
    const h = setup()
    await handleSessionComplete(h.db, SHOP, SESS, { inventory: { 牛乳: { qty: 0 } }, prices: {}, snapshot: snapFor({ 牛乳: { qty: 0 } }) })
    expect(h.rows('SELECT qty FROM inventory_lines')[0].qty).toBe(0)
  })

  it.each([['NaN', NaN], ['Infinity', Infinity], ['負数', -5]])(
    '発注: %s の数量は400で拒否する', async (_label, qty) => {
      const h = setup()
      const res = await handleOrderCreate(h.db, SHOP, { id: 'o1', lines: [{ item: '牛乳', qty }] })
      expect(res._status).toBe(400)
      expect(res.code).toBe('invalid_qty')
      expect(h.rows('SELECT * FROM orders')).toHaveLength(0)
    })

  it('発注: 数量0は「確認したが発注しない」行として受け付ける', async () => {
    const h = setup()
    const res = await handleOrderCreate(h.db, SHOP, { id: 'o1', lines: [{ item: '牛乳', qty: 0, excluded: true }] })
    expect(res.ok).toBe(true)
    expect(h.rows('SELECT qty, excluded FROM order_lines')[0]).toMatchObject({ qty: 0, excluded: 1 })
  })

  it.each([['NaN', NaN], ['Infinity', Infinity], ['0', 0], ['負数', -5]])(
    '入出庫: %s の数量は400で拒否する', async (_label, qty) => {
      const h = setup()
      const res = await handleMovementCreate(h.db, SHOP, { id: 'm1', type: 'in', lines: [{ item: '牛乳', qty }] })
      expect(res._status).toBe(400)
      expect(res.code).toBe('invalid_qty')
      expect(h.rows('SELECT * FROM movements')).toHaveLength(0)
    })

  it('上限を超える数量は拒否する', async () => {
    const h = setup()
    const res = await handleSessionComplete(h.db, SHOP, SESS,
      { inventory: { 牛乳: { qty: 1_000_001 } }, prices: {}, snapshot: snapFor({ 牛乳: { qty: 1_000_001 } }) })
    expect(res._status).toBe(400)
  })
})

describe('ID・日付・件数の検証', () => {
  it.each(['2026-13-01', '2026-02-30', '20260809', 'yesterday', '2026-8-9'])(
    '不正な日付 %s は400で拒否する', async (date) => {
      const h = setup()
      const res = await handleOrderCreate(h.db, SHOP, { id: 'o1', date, lines: [{ item: '牛乳', qty: 1 }] })
      expect(res._status).toBe(400)
      expect(res.code).toBe('invalid_date')
    })

  it('実在する日付は受け付ける（うるう日）', async () => {
    const h = setup()
    const res = await handleOrderCreate(h.db, SHOP, { id: 'o1', date: '2028-02-29', lines: [{ item: '牛乳', qty: 1 }] })
    expect(res.ok).toBe(true)
  })

  it.each(['../../etc', 'a'.repeat(65), 'id with space', 'id;DROP'])(
    '不正なID %s は400で拒否する', async (id) => {
      const h = setup()
      const res = await handleMovementCreate(h.db, SHOP, { id, type: 'in', lines: [{ item: '牛乳', qty: 1 }] })
      expect(res._status).toBe(400)
      expect(res.code).toBe('invalid_id')
    })

  it('上限ちょうどの明細は通り、上限+1は413で拒否する', async () => {
    const h = setup()
    expect((await handleOrderCreate(h.db, SHOP, { id: 'ok', lines: makeLines(MAX_LINES_PER_REQUEST) })).ok).toBe(true)
    const over = await handleOrderCreate(h.db, SHOP, { id: 'ng', lines: makeLines(MAX_LINES_PER_REQUEST + 1) })
    expect(over._status).toBe(413)
    expect(h.rows('SELECT * FROM orders WHERE id = ?', 'ng')).toHaveLength(0)
  })

  it.each([
    ['未指定',   undefined],
    ['空文字',   ''],
    ['typo',     'IN'],
    ['別の語',   'transfer'],
    ['数値',     1],
  ])('入出庫の種別が %s の場合は既定値へ倒さず400で拒否する', async (_label, type) => {
    const h = setup()
    const res = await handleMovementCreate(h.db, SHOP, { id: 'm1', type, lines: makeLines(1) })
    expect(res._status).toBe(400)
    expect(res.code).toBe('invalid_type')
    expect(h.rows('SELECT * FROM movements')).toHaveLength(0)
  })

  it('入出庫の orderId が不正な形なら、紐付けを外さず400で拒否する', async () => {
    const h = setup()
    const res = await handleMovementCreate(h.db, SHOP,
      { id: 'm1', type: 'in', orderId: 'bad id', lines: makeLines(1) })
    expect(res).toMatchObject({ _status: 400, code: 'invalid_id' })
    expect(h.rows('SELECT * FROM movements')).toHaveLength(0)
  })

  it('発注の sessionId が不正な形なら、null へ倒さず400で拒否する', async () => {
    const h = setup()
    const res = await handleOrderCreate(h.db, SHOP,
      { id: 'o1', sessionId: 'bad id', lines: makeLines(1) })
    expect(res).toMatchObject({ _status: 400, code: 'invalid_id' })
    expect(h.rows('SELECT * FROM orders')).toHaveLength(0)
  })

  it('セッション種別が不正なら stock へ倒さず400で拒否する', async () => {
    const h = setup()
    const { handleSessionCreate } = await import('../src/storeHandler.js')
    expect(await handleSessionCreate(h.db, SHOP, { type: 'delivery' }))
      .toMatchObject({ _status: 400, code: 'invalid_type' })
    h.sqlite.prepare("UPDATE sessions SET status = 'completed' WHERE id = ?").run(SESS)
    expect((await handleSessionCreate(h.db, SHOP, {})).type).toBe('stock')
  })

  it('進行中の棚卸があれば2つ目は作らない（409）。発注・ほかの店・破棄や完了の後は作れる（User 2027-01-01）', async () => {
    const h = setup()
    const { handleSessionCreate } = await import('../src/storeHandler.js')
    const stocks = () => h.rows("SELECT id FROM sessions WHERE shop_code = ? AND type = 'stock'", SHOP).length
    for (const status of ['active', 'incomplete']) {
      h.sqlite.prepare('UPDATE sessions SET status = ? WHERE id = ?').run(status, SESS)
      expect(await handleSessionCreate(h.db, SHOP, { type: 'stock' })).toMatchObject({ _status: 409, code: 'active_exists' })
    }
    expect(stocks()).toBe(1)
    expect((await handleSessionCreate(h.db, SHOP, { type: 'order' })).type).toBe('order')
    h.sqlite.prepare("UPDATE sessions SET deleted_at = '2027-01-01T00:00:00.000Z' WHERE id = ?").run(SESS)
    expect((await handleSessionCreate(h.db, SHOP, { type: 'stock' })).type).toBe('stock')
    expect(await handleSessionCreate(h.db, SHOP, { type: 'stock' })).toMatchObject({ _status: 409 })
    expect(stocks()).toBe(2)
  })

  it('セッション更新の itemCount が数値でなければ 0 へ倒さず400で拒否する', async () => {
    const h = setup()
    const { handleSessionUpdate } = await import('../src/storeHandler.js')
    expect(await handleSessionUpdate(h.db, SHOP, SESS, { status: 'active', itemCount: 'abc' }))
      .toMatchObject({ _status: 400, code: 'invalid_count' })
    expect(await handleSessionUpdate(h.db, SHOP, SESS, { status: 'active', itemCount: -1 }))
      .toMatchObject({ _status: 400, code: 'invalid_count' })
    expect(h.rows('SELECT item_count FROM sessions WHERE id = ?', SESS)[0].item_count).toBe(0)
  })

  // 上限は UTF-8 バイト数で見る。JSON.stringify().length（UTF-16 code unit）だと
  // 日本語の payload が実バイト数の3倍まで通っていた。
  it('payload 上限を UTF-8 バイト数で判定する', async () => {
    const h = setup()
    const { handleHistoryPost } = await import('../src/storeHandler.js')
    // 40万文字の日本語 = 約120万バイト。code unit 数では 100万を下回る。
    const japanese = 'あ'.repeat(400_000)
    expect(JSON.stringify({ note: japanese }).length).toBeLessThan(1_000_000)
    const res = await handleHistoryPost(h.db, SHOP, { date: '2026-08-09', note: japanese })
    expect(res._status).toBe(413)
    expect(h.rows('SELECT * FROM store_history')).toHaveLength(0)
  })

  it('棚卸も上限+1品目を413で拒否する', async () => {
    const h = setup()
    const res = await handleSessionComplete(h.db, SHOP, SESS,
      { inventory: makeInventory(MAX_LINES_PER_REQUEST + 1), prices: {}, snapshot: snapFor(makeInventory(MAX_LINES_PER_REQUEST + 1)) })
    expect(res._status).toBe(413)
  })
})

describe('D1実行上限への適合（公式制限 2026-08-09）', () => {
  // batch 内の statement が invocation あたりの query 数へ1件ずつ数えられる前提（厳しい側）で、
  // Free の 50 を超えないことを固定する。実D1での計測は未実施。
  function countBatchStatements(h) {
    let max = 0
    const orig = h.db.batch
    h.db.batch = async (stmts) => { max = Math.max(max, stmts.length); return orig(stmts) }
    return () => max
  }

  it.each([0, 1, 150, 351, MAX_LINES_PER_REQUEST])('棚卸 %i 品目の batch は41文以内', async (n) => {
    const h = setup()
    const peek = countBatchStatements(h)
    await handleSessionComplete(h.db, SHOP, SESS, { inventory: makeInventory(n), prices: {}, snapshot: snapFor(makeInventory(n)) })
    expect(peek()).toBeLessThanOrEqual(41)
  })

  it.each([1, 150, 351, MAX_LINES_PER_REQUEST])('発注 %i 行の batch は41文以内', async (n) => {
    const h = setup()
    const peek = countBatchStatements(h)
    await handleOrderCreate(h.db, SHOP, { id: 'o1', lines: makeLines(n) })
    expect(peek()).toBeLessThanOrEqual(41)
  })

  it.each([1, 150, 351, MAX_LINES_PER_REQUEST])('入出庫 %i 行の batch は41文以内', async (n) => {
    const h = setup()
    const peek = countBatchStatements(h)
    await handleMovementCreate(h.db, SHOP, { id: 'm1', type: 'in', lines: makeLines(n) })
    expect(peek()).toBeLessThanOrEqual(41)
  })

  it('まとめ行数は bound parameter 100 を超えない', () => {
    // 固定は 品目の ID の表（ITEM-001）を含む: 棚卸 takenAt,ids,id,shop,claim ／ 発注・入出庫 date,ids,createdAt,id,shop
    expect(INVENTORY_ROWS_PER_STATEMENT * 5 + 5).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS)
    expect(ORDER_ROWS_PER_STATEMENT     * 7 + 5).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS)
    expect(MOVEMENT_ROWS_PER_STATEMENT  * 5 + 5).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS)
  })

  it('351品目（R-001の実データ規模）が欠けずに保存される', async () => {
    const h = setup()
    const res = await handleSessionComplete(h.db, SHOP, SESS, { inventory: makeInventory(351), prices: {}, snapshot: snapFor(makeInventory(351)) })
    expect(res.ok).toBe(true)
    expect(h.rows('SELECT * FROM inventory_lines')).toHaveLength(351)
  })

  // batch 内の文数だけでなく、1リクエストが実際に投げる D1 クエリの総本数を数える。
  // 認証2本ぶん（verifyAuth）は handler の外なので、ここへ足して 50 と比べる。
  const AUTH_QUERIES = 2

  it.each([1, 150, 351, MAX_LINES_PER_REQUEST])(
    '棚卸完了 %i 品目の総クエリ本数が Free の 50 に収まる', async (n) => {
      const h = setup()
      h.resetCounters()
      const res = await handleSessionComplete(h.db, SHOP, SESS,
        { inventory: makeInventory(n), prices: {}, snapshot: snapFor(makeInventory(n)) })
      expect(res.ok).toBe(true)
      const c = h.counters()
      expect(c.queries + AUTH_QUERIES).toBeLessThanOrEqual(D1_QUERIES_PER_INVOCATION_FREE)
      expect(c.maxBoundParams).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS)
    })

  it.each([1, MAX_LINES_PER_REQUEST])(
    '発注 %i 行の総クエリ本数が Free の 50 に収まる', async (n) => {
      const h = setup()
      h.resetCounters()
      expect((await handleOrderCreate(h.db, SHOP, { id: 'o1', lines: makeLines(n) })).ok).toBe(true)
      const c = h.counters()
      expect(c.queries + AUTH_QUERIES).toBeLessThanOrEqual(D1_QUERIES_PER_INVOCATION_FREE)
      expect(c.maxBoundParams).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS)
    })

  it.each([1, MAX_LINES_PER_REQUEST])(
    '入出庫 %i 行の総クエリ本数が Free の 50 に収まる', async (n) => {
      const h = setup()
      h.resetCounters()
      expect((await handleMovementCreate(h.db, SHOP, { id: 'm1', type: 'in', lines: makeLines(n) })).ok).toBe(true)
      const c = h.counters()
      expect(c.queries + AUTH_QUERIES).toBeLessThanOrEqual(D1_QUERIES_PER_INVOCATION_FREE)
      expect(c.maxBoundParams).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS)
    })
})

describe('order / movement の削除を原子的にする', () => {
  it('発注削除は明細とヘッダを両方消す', async () => {
    const h = setup()
    await handleOrderCreate(h.db, SHOP, { id: 'o1', lines: makeLines(5) })
    expect((await handleOrderDelete(h.db, SHOP, 'o1')).ok).toBe(true)
    expect(h.rows('SELECT * FROM orders')).toHaveLength(0)
    expect(h.rows('SELECT * FROM order_lines')).toHaveLength(0)
  })

  it('発注削除の途中で落ちても、明細だけ消えた状態を残さない', async () => {
    const h = setup()
    await handleOrderCreate(h.db, SHOP, { id: 'o1', lines: makeLines(5) })
    h.failBatchAt(1)   // 明細DELETE の後、ヘッダDELETE の前
    const res = await handleOrderDelete(h.db, SHOP, 'o1')
    expect(res._status).toBe(503)
    expect(h.rows('SELECT * FROM orders')).toHaveLength(1)
    expect(h.rows('SELECT * FROM order_lines')).toHaveLength(5)
  })

  it('入出庫削除も明細とヘッダを1トランザクションで消す', async () => {
    const h = setup()
    await handleMovementCreate(h.db, SHOP, { id: 'm1', type: 'in', lines: makeLines(4) })
    h.failBatchAt(1)
    expect((await handleMovementDelete(h.db, SHOP, 'm1'))._status).toBe(503)
    expect(h.rows('SELECT * FROM movement_lines')).toHaveLength(4)
    expect((await handleMovementDelete(h.db, SHOP, 'm1')).ok).toBe(true)
    expect(h.rows('SELECT * FROM movements')).toHaveLength(0)
    expect(h.rows('SELECT * FROM movement_lines')).toHaveLength(0)
  })

  it('他店舗の入出庫は404で、所有店舗のデータを消さない', async () => {
    const h = setup()
    h.seedStore(OTHER)
    await handleMovementCreate(h.db, SHOP, { id: 'm1', type: 'in', lines: makeLines(2) })
    const res = await handleMovementDelete(h.db, OTHER, 'm1')
    expect(res._status).toBe(404)
    expect(h.rows('SELECT * FROM movements')).toHaveLength(1)
    expect(h.rows('SELECT * FROM movement_lines')).toHaveLength(2)
  })

  it('他店舗IDの作成は409で、所有店舗の明細を書き換えない', async () => {
    const h = setup()
    h.seedStore(OTHER)
    await handleOrderCreate(h.db, SHOP, { id: 'o1', supplier: '八百屋', lines: makeLines(3) })
    const res = await handleOrderCreate(h.db, OTHER, { id: 'o1', supplier: '乗っ取り', lines: makeLines(1) })
    expect(res._status).toBe(409)
    expect(h.rows('SELECT supplier FROM orders WHERE id = ?', 'o1')[0].supplier).toBe('八百屋')
    expect(h.rows('SELECT * FROM order_lines WHERE order_id = ?', 'o1')).toHaveLength(3)
  })
})

describe('snapshot を完了と同じトランザクションで書く（DATA-001 / F-001）', () => {
  // inventory と一致する snapshot（DATA-002 §1）。既定は 牛乳 1 件。
  const snap = (sessionId, date = undefined, inventory = { 牛乳: { qty: 1 } }) =>
    snapFor(inventory, { sessionId, date })

  it('完了APIひとつで sessions・inventory_lines・store_history が揃う', async () => {
    const h = setup()
    const res = await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: { 牛乳: { qty: 1 } }, prices: {}, takenAt: '2026-08-09',
      snapshot: snap(SESS, '2026-08-09'),
    })
    expect(res.ok).toBe(true)
    expect(res.snapshotSaved).toBe(true)
    expect(h.rows('SELECT status FROM sessions WHERE id = ?', SESS)[0].status).toBe('completed')
    expect(h.rows('SELECT * FROM inventory_lines')).toHaveLength(1)
    expect(h.rows('SELECT session_id FROM store_history')[0].session_id).toBe(SESS)
  })

  it('途中で落ちたら snapshot も残らない（部分成功を作らない）', async () => {
    const h = setup()
    h.failBatchAt(2)
    const res = await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: makeInventory(30), prices: {}, takenAt: '2026-08-09', snapshot: snap(SESS, '2026-08-09', makeInventory(30)),
    })
    expect(res._status).toBe(503)
    expect(h.rows('SELECT * FROM store_history')).toHaveLength(0)
    expect(h.rows('SELECT * FROM inventory_lines')).toHaveLength(0)
    expect(h.rows('SELECT status FROM sessions WHERE id = ?', SESS)[0].status).toBe('active')
  })

  it('同じ完了要求の再送で snapshot が重複しない', async () => {
    const h = setup()
    const body = { inventory: { 牛乳: { qty: 1 } }, prices: {}, takenAt: '2026-08-09', snapshot: snap(SESS, '2026-08-09') }
    await handleSessionComplete(h.db, SHOP, SESS, body)
    await handleSessionComplete(h.db, SHOP, SESS, body)
    expect(h.rows('SELECT * FROM store_history')).toHaveLength(1)
  })

  it('同じ日の2回目の棚卸が1回目のスナップショットを上書きしない（F-001）', async () => {
    const h = setup()
    const SESS2 = '33333333-3333-4333-8333-333333333333'
    h.sqlite.prepare(
      'INSERT INTO sessions (id, shop_code, started_at, status, item_count, type) VALUES (?, ?, ?, ?, 0, ?)'
    ).run(SESS2, SHOP, '2026-08-09T09:00:00.000Z', 'active', 'stock')

    await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: { 牛乳: { qty: 1 } }, prices: {}, takenAt: '2026-08-09', snapshot: snap(SESS, '2026-08-09'),
    })
    await handleSessionComplete(h.db, SHOP, SESS2, {
      inventory: { 砂糖: { qty: 5 } }, prices: {}, takenAt: '2026-08-09', snapshot: snap(SESS2, '2026-08-09', { 砂糖: { qty: 5 } }),
    })

    const rows = h.rows('SELECT session_id, snapshot_date FROM store_history ORDER BY id')
    expect(rows).toHaveLength(2)
    expect(rows.map(r => r.session_id)).toEqual([SESS, SESS2])
    expect(rows.every(r => r.snapshot_date === '2026-08-09')).toBe(true)
    // 明細もセッションごとに分かれている
    expect(h.rows('SELECT item_name FROM inventory_lines WHERE session_id = ?', SESS).map(r => r.item_name)).toEqual(['牛乳'])
    expect(h.rows('SELECT item_name FROM inventory_lines WHERE session_id = ?', SESS2).map(r => r.item_name)).toEqual(['砂糖'])
  })

  it('client が別セッションのsessionIdを詐称しても、完了したセッションの行になる', async () => {
    const h = setup()
    await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: { 牛乳: { qty: 1 } }, prices: {},
      takenAt: '2026-08-09', snapshot: snap('99999999-9999-4999-8999-999999999999', '2026-08-09'),
    })
    expect(h.rows('SELECT session_id FROM store_history')[0].session_id).toBe(SESS)
  })

  it('snapshot 無しの完了要求は400で拒否し、明細も完了状態も書かない', async () => {
    const h = setup()
    const res = await handleSessionComplete(h.db, SHOP, SESS, { inventory: { 牛乳: { qty: 1 } }, prices: {} })
    expect(res._status).toBe(400)
    expect(res.code).toBe('snapshot_required')
    expect(h.rows('SELECT * FROM store_history')).toHaveLength(0)
    expect(h.rows('SELECT * FROM inventory_lines')).toHaveLength(0)
    expect(h.rows('SELECT status FROM sessions WHERE id = ?', SESS)[0].status).toBe('active')
  })

  it.each([
    ['配列', []], ['文字列', 'x'], ['数値', 1],
  ])('snapshot が object でない（%s）場合も400で拒否する', async (_label, snapshot) => {
    const h = setup()
    const res = await handleSessionComplete(h.db, SHOP, SESS, { inventory: { 牛乳: { qty: 1 } }, prices: {}, snapshot })
    expect(res._status).toBe(400)
    expect(h.rows('SELECT * FROM store_history')).toHaveLength(0)
  })

  it('成功応答は snapshotSaved:true と server 側 revision を返す', async () => {
    const h = setup()
    const res = await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: { 牛乳: { qty: 1 } }, prices: {}, takenAt: '2026-08-09', snapshot: snap(SESS, '2026-08-09'),
    })
    expect(res.snapshotSaved).toBe(true)
    expect(res.serverRevision).toBeGreaterThan(0)
    expect(typeof res.serverSavedAt).toBe('string')
  })

  // 「存在確認 → batch」の隙間でセッションが消える競合。VALUES 形式の INSERT では
  // snapshot だけが書き込まれ、一覧に出ない孤児が残っていた（DATA-002 / F-004）。
  it('存在確認の後にセッションが消えても、snapshot だけが残らない', async () => {
    const h = setup()
    h.onNextBatch(() => {
      h.sqlite.prepare('DELETE FROM sessions WHERE id = ?').run(SESS)
    })
    const res = await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: { 牛乳: { qty: 1 } }, prices: {}, takenAt: '2026-08-09', snapshot: snap(SESS, '2026-08-09'),
    })
    expect(res._status).toBe(404)
    expect(res.code).toBe('session_not_found')
    expect(h.rows('SELECT * FROM store_history')).toHaveLength(0)
    expect(h.rows('SELECT * FROM inventory_lines')).toHaveLength(0)
  })

  it('セッションが他店舗のものへ変わっても、snapshot だけが残らない', async () => {
    const h = setup()
    h.seedStore(OTHER)
    h.onNextBatch(() => {
      h.sqlite.prepare('UPDATE sessions SET shop_code = ? WHERE id = ?').run(OTHER, SESS)
    })
    const res = await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: { 牛乳: { qty: 1 } }, prices: {}, takenAt: '2026-08-09', snapshot: snap(SESS, '2026-08-09'),
    })
    expect(res._status).toBe(404)
    expect(h.rows('SELECT * FROM store_history')).toHaveLength(0)
  })

  // batch のどの statement で落ちても、3テーブルすべてが元へ戻ること。
  it.each([0, 1, 2, 3])('batch の %i 番目で落ちても全体が巻き戻る', async (failIndex) => {
    const h = setup()
    h.failBatchAt(failIndex)
    const res = await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: makeInventory(25), prices: {}, takenAt: '2026-08-09', snapshot: snap(SESS, '2026-08-09', makeInventory(25)),
    })
    expect(res._status).toBe(503)
    expect(res.retryable).toBe(true)
    expect(h.rows('SELECT * FROM inventory_lines')).toHaveLength(0)
    expect(h.rows('SELECT * FROM store_history')).toHaveLength(0)
    expect(h.rows('SELECT status, ended_at FROM sessions WHERE id = ?', SESS)[0])
      .toMatchObject({ status: 'active', ended_at: null })
  })

  it('takenAt / snapshot.date の不正値は既定値へ倒さず400で拒否する', async () => {
    const h = setup()
    const bad = await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: { 牛乳: { qty: 1 } }, prices: {}, takenAt: 'yesterday', snapshot: snap(SESS, '2026-08-09'),
    })
    expect(bad).toMatchObject({ _status: 400, code: 'invalid_date' })

    const badSnapDate = await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: { 牛乳: { qty: 1 } }, prices: {}, takenAt: '2026-02-30', snapshot: snap(SESS, '2026-02-30'),
    })
    expect(badSnapDate).toMatchObject({ _status: 400, code: 'invalid_date' })
    expect(h.rows('SELECT * FROM inventory_lines')).toHaveLength(0)
  })
})

describe('履歴の server revision（第2セッション §2）', () => {
  // inventory と一致する snapshot（DATA-002 §1）。既定は 牛乳 1 件。
  const snap = (sessionId, date = undefined, inventory = { 牛乳: { qty: 1 } }) =>
    snapFor(inventory, { sessionId, date })

  // 同じ session を内容を変えて完了し直すことは DATA-002 再レビュー §3 で禁止された。
  // 同一行の upsert ごとに revision が増えることは、訂正経路（POST /history）で確認する。
  it('同じ session の upsert ごとに revision が増える', async () => {
    const h = setup()
    const { handleHistoryPost } = await import('../src/storeHandler.js')
    const revisions = []
    for (let i = 0; i < 3; i++) {
      const res = await handleHistoryPost(h.db, SHOP, {
        date: '2026-08-09', sessionId: SESS, items: [{ item: '牛乳', qty: i + 1 }],
      })
      revisions.push(res.serverRevision)
    }
    expect(h.rows('SELECT * FROM store_history')).toHaveLength(1)
    expect(revisions[1]).toBeGreaterThan(revisions[0])
    expect(revisions[2]).toBeGreaterThan(revisions[1])
  })

  it('POST /history も保存のたびに revision と server 保存時刻を返す', async () => {
    const h = setup()
    const { handleHistoryPost } = await import('../src/storeHandler.js')
    const first  = await handleHistoryPost(h.db, SHOP, { date: '2026-07-07', items: [] })
    const second = await handleHistoryPost(h.db, SHOP, { date: '2026-07-07', items: [{ item: 'A', qty: 1 }] })

    expect(first.ok).toBe(true)
    expect(second.serverRevision).toBeGreaterThan(first.serverRevision)
    expect(second.serverSavedAt).toBeTruthy()
    expect(h.rows('SELECT * FROM store_history')).toHaveLength(1)
  })

  it('GET /history は serverRevision / serverSavedAt を返し、client の updatedAt を採用しない', async () => {
    const h = setup()
    const { handleHistoryGet } = await import('../src/storeHandler.js')
    await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: { 牛乳: { qty: 1 } }, prices: {},
      // 端末時計が未来へずれている想定。server 側の判定には使わせない。
      snapshot: { ...snap(SESS), updatedAt: '2099-01-01T00:00:00.000Z', savedAt: '2099-01-01T00:00:00.000Z' },
    })
    const [row] = await handleHistoryGet(h.db, SHOP)
    expect(row.serverRevision).toBeGreaterThan(0)
    expect(row.serverSavedAt.startsWith('2099')).toBe(false)
  })

  it('別セッションを保存しても、既存行の revision は下がらない', async () => {
    const h = setup()
    const SESS2 = '44444444-4444-4444-8444-444444444444'
    h.sqlite.prepare(
      "INSERT INTO sessions (id, shop_code, started_at, status, item_count, type) VALUES (?, ?, ?, 'active', 0, 'stock')"
    ).run(SESS2, SHOP, '2026-08-10T09:00:00.000Z')

    const a = await handleSessionComplete(h.db, SHOP, SESS,  { inventory: { A: { qty: 1 } }, prices: {}, takenAt: '2026-08-09', snapshot: snap(SESS, '2026-08-09', { A: { qty: 1 } }) })
    const b = await handleSessionComplete(h.db, SHOP, SESS2, { inventory: { B: { qty: 1 } }, prices: {}, takenAt: '2026-08-10', snapshot: snap(SESS2, '2026-08-10', { B: { qty: 1 } }) })
    expect(b.serverRevision).toBeGreaterThan(a.serverRevision)

    const rows = h.rows('SELECT session_id, revision FROM store_history ORDER BY revision')
    expect(rows.map(r => r.session_id)).toEqual([SESS, SESS2])
  })
})

describe('履歴の削除は同日の別セッションを巻き込まない', () => {
  it('sessionId 指定で該当セッションだけ消える', async () => {
    const h = setup()
    const SESS2 = '33333333-3333-4333-8333-333333333333'
    h.sqlite.prepare(
      'INSERT INTO sessions (id, shop_code, started_at, status, item_count, type) VALUES (?, ?, ?, ?, 0, ?)'
    ).run(SESS2, SHOP, '2026-08-09T09:00:00.000Z', 'active', 'stock')
    for (const id of [SESS, SESS2]) {
      await handleSessionComplete(h.db, SHOP, id, {
        inventory: { 牛乳: { qty: 1 } }, prices: {}, takenAt: '2026-08-09',
        snapshot: snapFor({ 牛乳: { qty: 1 } }, { sessionId: id, date: '2026-08-09' }),
      })
    }
    const { handleHistoryDelete } = await import('../src/storeHandler.js')
    // 完了した記録は消せない（User指示 2026-09-30）。どちらも残る
    expect((await handleHistoryDelete(h.db, SHOP, SESS))._status).toBe(409)
    expect(h.rows('SELECT session_id FROM store_history ORDER BY session_id').map(r => r.session_id)).toEqual([SESS, SESS2].sort())
    // セッション行の無い記録（孤児）だけは消せる。同日の別セッションは巻き込まない
    h.sqlite.prepare('DELETE FROM sessions WHERE id = ?').run(SESS)
    expect((await handleHistoryDelete(h.db, SHOP, SESS)).ok).toBe(true)
    expect(h.rows('SELECT session_id FROM store_history').map(r => r.session_id)).toEqual([SESS2])
  })

  it('日付指定の削除は session_id を持つ行を消さない（legacy行だけ）', async () => {
    const h = setup()
    const { handleHistoryPost, handleHistoryDelete } = await import('../src/storeHandler.js')
    await handleHistoryPost(h.db, SHOP, { date: '2026-07-07', items: [] })          // legacy（過去取込）
    await handleSessionComplete(h.db, SHOP, SESS, {
      inventory: { 牛乳: { qty: 1 } }, prices: {}, takenAt: '2026-07-07',
      snapshot: snapFor({ 牛乳: { qty: 1 } }, { sessionId: SESS, date: '2026-07-07' }),
    })
    expect(h.rows('SELECT * FROM store_history')).toHaveLength(2)

    await handleHistoryDelete(h.db, SHOP, '2026-07-07')
    expect(h.rows('SELECT session_id FROM store_history').map(r => r.session_id)).toEqual([SESS])
  })

  it('削除件数を返し、対象が無ければ removed:0（成功と区別できる）', async () => {
    const h = setup()
    const { handleHistoryDelete } = await import('../src/storeHandler.js')
    expect(await handleHistoryDelete(h.db, SHOP, SESS)).toMatchObject({ ok: true, removed: 0 })
  })

  it.each(['../etc', 'a b', 'a'.repeat(65)])('不正な削除キー %s は400で拒否する', async (key) => {
    const h = setup()
    const { handleHistoryDelete } = await import('../src/storeHandler.js')
    expect(await handleHistoryDelete(h.db, SHOP, key))
      .toMatchObject({ _status: 400, code: 'invalid_id' })
  })
})


// 品目の変わらない ID（ITEM-001 I-2・migration 0038）
describe('明細に品目の ID を残す — 実SQLite', () => {
  const GOOD = 'it_00000000000000aa'
  it('棚卸の明細: 届いた ID を使い、無ければ店舗コード＋名前から計算する', async () => {
    const h = setup()
    const inv = { 牛乳: { qty: 3, unit: '本', itemId: GOOD }, 砂糖: { qty: 2, unit: 'kg' } }
    const res = await handleSessionComplete(h.db, SHOP, SESS, { inventory: inv, prices: {}, snapshot: snapFor(inv) })
    expect(res.ok).toBe(true)
    const rows = Object.fromEntries(h.rows('SELECT item_name, item_id FROM inventory_lines WHERE session_id = ?', SESS).map(r => [r.item_name, r.item_id]))
    expect(rows).toEqual({ 牛乳: GOOD, 砂糖: itemIdFor(SHOP, '砂糖') })
  })

  it('発注・入出庫の明細: 形の正しくない ID は使わない', async () => {
    const h = setup()
    await handleOrderCreate(h.db, SHOP, { id: 'o1', lines: [{ item: 'トマト', qty: 2, itemId: 'bad' }, { item: '塩', qty: 1, itemId: GOOD }] })
    await handleMovementCreate(h.db, SHOP, { id: 'm1', type: 'in', lines: [{ item: 'トマト', qty: 4 }] })
    const ol = Object.fromEntries(h.rows('SELECT item, item_id FROM order_lines WHERE order_id = ?', 'o1').map(r => [r.item, r.item_id]))
    expect(ol).toEqual({ トマト: itemIdFor(SHOP, 'トマト'), 塩: GOOD })
    expect(h.rows('SELECT item_id FROM movement_lines WHERE movement_id = ?', 'm1')[0].item_id).toBe(itemIdFor(SHOP, 'トマト'))
  })

  it('500行の入出庫でも ID が全行に入る（文の本数は上の「41文以内」で確認）', async () => {
    const h = setup()
    await handleMovementCreate(h.db, SHOP, { id: 'm2', type: 'in', lines: makeLines(MAX_LINES_PER_REQUEST) })
    expect(h.rows("SELECT COUNT(*) AS n FROM movement_lines WHERE movement_id = 'm2' AND item_id LIKE 'it_%'")[0].n).toBe(MAX_LINES_PER_REQUEST)
  })
})

describe('変更履歴（session_audit）— 実SQLite', () => {
  it('200件を1要求で保存でき、1文の bound parameter が 100 を超えない。品目の ID も入る', async () => {
    const h = setup()
    const entries = Array.from({ length: 200 }, (_, i) => ({ id: `e${i}`, ingredient: `品目${i % 30}`, action: 'add', delta: 1, totalQty: i, unit: '個', enteredBy: 'A', at: 1000 + i }))
    h.resetCounters()
    const res = await handleAuditAppend(h.db, SHOP, SESS, { entries })
    expect(res.ok).toBe(true)
    expect(h.counters().maxBoundParams).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS)
    expect(h.rows('SELECT COUNT(*) AS n FROM session_audit WHERE session_id = ?', SESS)[0].n).toBe(200)
    expect(h.rows("SELECT item_id FROM session_audit WHERE id = 'e0'")[0].item_id).toBe(itemIdFor(SHOP, '品目0'))
  })
})
