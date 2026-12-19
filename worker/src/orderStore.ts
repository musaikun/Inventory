// 発注の読み書き（orders・order_lines）。storeHandler.js から移した（REF-001）。
// 経路とテストは storeHandler.js から今のまま読む。_orderWrite は発注セッションの完了（storeHandler.js）も使う
import { batchWithLog, _ledgerStmts } from './changeLog.js'
import type { LogActor } from './changeLog.js'
import { itemIdMapJson, itemIdFromMapSql } from './itemId.js'
import { _now, clampClientIso, _sinceDate } from './workerUtils.js'
import { _tooLarge } from './storeLimits.js'
import { MAX_LINES_PER_REQUEST, MAX_INGREDIENT_LEN, MAX_UNIT_LEN, MAX_SUPPLIER_LEN, MAX_ORDER_QTY, ORDER_ROWS_PER_STATEMENT } from './constants.js'
import { parseClientId, parseDate, parseQty, parseOptionalNumber, text, chunk, valueRows } from './validate.js'
import { dotField, getField } from './unknownField.js'
import type { OrderRow, OrderLineRow } from './d1Rows.js'

/** 一覧に返す発注の明細1行 */
interface OrderLineOut { item: string, qty: number, unit: string, stock: number | null, lot: number, postStock: number | null, excluded: boolean }
/** 確かめた発注の明細1行（書く前） */
export interface OrderLineIn {
  item: string, qty: number, stock: number | null, postStock: number | null, itemId: unknown, unit: string, lot: number, excluded: 0 | 1
}
type Fail = { _status: number, code?: string, error: string }
/** 発注1件を書く文。検証に失敗したら { error } */
export type OrderWrite = { error: Fail } | { orderId: string, statements: D1PreparedStatement[], lines: OrderLineIn[] }

// 発注レコードの正は D1。学習（曜日別・適正在庫）はクライアントが order_lines から算出する。

// GET /store/:code/orders?sinceDays=400
// 直近 sinceDays 日ぶんの発注レコードを新しい順で返す（クライアントの applyRemoteOrders 用）。
export async function handleOrdersGet(db: D1Database, code: string, sinceDays: unknown) {
  const since = _sinceDate(sinceDays, 400)

  const heads = (await db.prepare(
    'SELECT id, order_date, supplier, axis, session_id, saved_at FROM orders WHERE shop_code = ? AND order_date >= ? ORDER BY order_date DESC LIMIT 1000'
  ).bind(code, since).all<Pick<OrderRow, 'id' | 'order_date' | 'supplier' | 'axis' | 'session_id' | 'saved_at'>>()).results ?? []
  if (heads.length === 0) return []

  const lineRows = (await db.prepare(
    'SELECT order_id, item, qty, unit, stock, lot, post_stock, excluded FROM order_lines WHERE shop_code = ? AND order_date >= ?'
  ).bind(code, since).all<Pick<OrderLineRow, 'order_id' | 'item' | 'qty' | 'unit' | 'stock' | 'lot' | 'post_stock' | 'excluded'>>()).results ?? []

  // Map で持つ（{} だと ID が constructor・__proto__ などのとき Object の項目に当たって落ちる・BUG-004）
  const byOrder = new Map<string, OrderLineOut[]>()
  for (const l of lineRows) {
    const list = byOrder.get(l.order_id) ?? []
    byOrder.set(l.order_id, list)
    list.push({
      item:      l.item,
      qty:       l.qty,
      unit:      l.unit ?? '',
      stock:     l.stock ?? null,
      lot:       l.lot ?? 1,
      postStock: l.post_stock ?? null,
      excluded:  !!l.excluded,
    })
  }

  return heads.map(h => ({
    id:        h.id,
    date:      h.order_date,
    supplier:  h.supplier ?? '',
    axis:      h.axis ?? '',
    sessionId: h.session_id ?? null,
    savedAt:   h.saved_at,
    lines:     byOrder.get(h.id) ?? [],
  }))
}

// POST /store/:code/orders  body: 発注レコード { id, date, supplier, axis, sessionId, savedAt, lines[] }
// 同一 id の再送は冪等（行を貼り直す）。
/**
 * 発注1件を書く文（ヘッダ・明細の削除・明細の追加）を組む。検証に失敗したら { error }。
 * 発注の保存（POST /orders）と、発注セッションの完了（同じトランザクションで記録を確定）の共通部品。
 */
export async function _orderWrite(db: D1Database, code: string, body: unknown, now: string): Promise<OrderWrite> {
  // 今の動きのまま: 本文が null・undefined なら読めずに落ちる（dotField は JS の本文.項目 と同じ）
  const f = (k: string): unknown => dotField(body, k)
  const id = parseClientId(f('id'))
  if (id === undefined) return { error: { _status: 400, code: 'invalid_id', error: 'IDの形式が不正です' } }
  const orderId = id ?? crypto.randomUUID()

  const date = parseDate(f('date'), now.slice(0, 10))
  if (date === null) return { error: { _status: 400, code: 'invalid_date', error: '日付の形式が不正です' } }

  const rawLines = f('lines')
  if (!Array.isArray(rawLines)) return { error: { _status: 400, error: '発注行がありません' } }
  if (rawLines.length > MAX_LINES_PER_REQUEST) return { error: { _status: 413, error: '発注行が多すぎます' } }

  // 数量は「発注しない行は送らない」契約。0・負数・NaN・Infinity・桁外れは拒否し、
  // 黙って0や1へ丸めない（DATA-001）。
  const clean: OrderLineIn[] = []
  for (const l of rawLines) {
    const g = (k: string): unknown => getField(l, k)
    const item = text(g('item'), MAX_INGREDIENT_LEN)
    if (!item) continue
    // 0 は「確認したが発注しない」行として正当（excluded と併用される）。
    // 負数・NaN・Infinity・桁外れだけを拒否する。
    const qty = parseQty(g('qty'), { min: 0, max: MAX_ORDER_QTY })
    if (qty === null) return { error: { _status: 400, code: 'invalid_qty', error: `発注数が不正です: ${item}` } }
    const stock = parseOptionalNumber(g('stock'), { min: -MAX_ORDER_QTY, max: MAX_ORDER_QTY })
    if (stock === undefined) return { error: { _status: 400, code: 'invalid_qty', error: `在庫数が不正です: ${item}` } }
    const postStock = parseOptionalNumber(g('postStock'), { min: -MAX_ORDER_QTY, max: MAX_ORDER_QTY })
    if (postStock === undefined) return { error: { _status: 400, code: 'invalid_qty', error: `発注後在庫が不正です: ${item}` } }
    const lotNum = parseOptionalNumber(g('lot'), { min: Number.MIN_VALUE, max: MAX_ORDER_QTY })
    if (lotNum === undefined) return { error: { _status: 400, code: 'invalid_qty', error: `入数が不正です: ${item}` } }
    clean.push({
      item, qty, stock, postStock, itemId: g('itemId'),   // ID は形を検めて使う（itemIdMapJson）
      unit:     text(g('unit'), MAX_UNIT_LEN),
      lot:      lotNum ?? 1,
      excluded: g('excluded') ? 1 : 0,
    })
  }
  if (clean.length === 0) return { error: { _status: 400, error: '有効な発注行がありません' } }

  // 紐付け先セッションIDは形式不正なら拒否する。旧実装は `?? null` で黙って
  // 「紐付けなし」へ倒しており、発注が棚卸セッションから切り離されていた。
  const linkedSessionId = parseClientId(f('sessionId'))
  if (linkedSessionId === undefined) {
    return { error: { _status: 400, code: 'invalid_id', error: 'セッションIDの形式が不正です' } }
  }

  // テナント境界: orders.id はグローバルPK。同じidを別店舗が指定しても、
  // 他店のヘッダ・明細を更新できないようownerを確認する。
  const owner = await db.prepare('SELECT shop_code FROM orders WHERE id = ?').bind(orderId).first<Pick<OrderRow, 'shop_code'>>()
  if (owner && owner.shop_code !== code) return { error: { _status: 409, error: '保存できませんでした' } }

  // ヘッダ・明細削除・明細追加を1つの batch（=1トランザクション）で書く（DATA-001）。
  // 以前はヘッダ→削除→N回INSERTが独立したwriteで、途中で落ちると
  // 「ヘッダはあるが明細が消えたまま」「一部の行だけ入った」状態が残った。
  //
  // SELECT後に別店舗が同じidを作る競合は upsert 自身の WHERE が原子的に拒否する。
  // batch は途中で中断できないため、明細INSERTも EXISTS で持ち主を確認し、
  // ヘッダが拒否された場合に明細だけが入るのを防ぐ。
  const headStmt = db.prepare(`
    INSERT INTO orders (id, shop_code, order_date, supplier, axis, session_id, saved_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET order_date = excluded.order_date, supplier = excluded.supplier, axis = excluded.axis,
      saved_at = excluded.saved_at
    WHERE orders.shop_code = excluded.shop_code
  `).bind(orderId, code, date, text(f('supplier'), MAX_SUPPLIER_LEN), text(f('axis'), MAX_SUPPLIER_LEN),
          linkedSessionId, clampClientIso(f('savedAt') ?? now))   // 未来すぎる端末の時刻は今に（CLOCK-001）

  const delStmt = db.prepare('DELETE FROM order_lines WHERE order_id = ? AND shop_code = ?').bind(orderId, code)

  // 明細は複数行を1文へまとめる。1行1文だと N+2 statements になり、
  // Free の「Queries per Worker invocation = 50」を超える（D1公式制限・2026-08-09確認）。
  // 持ち主の確認は JOIN 元の orders 絞り込みが担う。
  const lineStmts = chunk(clean, ORDER_ROWS_PER_STATEMENT).map(group => {
    const { sql: values, col } = valueRows(group.length,
      ['item', 'qty', 'unit', 'stock', 'lot', 'post_stock', 'excluded'])
    // bind はSQL文中の ? の出現順。SELECTリストの2個（order_date, created_at）が先、
    // 次にFROM内の VALUES、最後にWHEREの2個。
    const binds: unknown[] = [date, itemIdMapJson(group, code), now]
    for (const l of group) binds.push(l.item, l.qty, l.unit, l.stock, l.lot, l.postStock, l.excluded)
    binds.push(orderId, code)
    return db.prepare(`
      INSERT INTO order_lines (order_id, shop_code, order_date, item_id, item, qty, unit, stock, lot, post_stock, excluded, created_at)
      SELECT o.id, o.shop_code, ?, ${itemIdFromMapSql(col.item)}, ${col.item}, ${col.qty}, ${col.unit}, ${col.stock}, ${col.lot}, ${col.post_stock}, ${col.excluded}, ?
      FROM orders o, (VALUES ${values}) v
      WHERE o.id = ? AND o.shop_code = ?
    `).bind(...binds)
  })

  return { orderId, statements: [headStmt, delStmt, ...lineStmts], lines: clean }
}

export async function handleOrderCreate(db: D1Database, code: string, body: unknown = {}) {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }

  const now = _now()
  const w = await _orderWrite(db, code, body, now)
  if ('error' in w) return w.error
  const { orderId } = w

  let results: D1Result[] | undefined
  try {
    results = await db.batch(w.statements)
  } catch (e) {
    console.error('[storeHandler] order create batch failed:', code, orderId, getField(e, 'message') ?? e)
    return { _status: 503, code: 'order_save_failed', retryable: true, error: '保存できませんでした' }
  }

  const headWrite = results?.[0]
  if (headWrite?.success !== true || headWrite?.meta?.changes !== 1) {
    return { _status: 409, error: '保存できませんでした' }
  }
  return { ok: true, id: orderId }
}

// DELETE /store/:code/orders/:id
export async function handleOrderDelete(db: D1Database, code: string, id: string, { actor = null }: { actor?: LogActor | null } = {}) {
  // 不存在と他店舗所有を同じ404にして、idの存在有無を別店舗へ開示しない。
  const owner = await db.prepare('SELECT shop_code FROM orders WHERE id = ?').bind(id).first<Pick<OrderRow, 'shop_code'>>()
  if (!owner || owner.shop_code !== code) {
    return { _status: 404, code: 'order_not_found', error: '発注が見つかりません' }
  }

  // 明細とヘッダを1 batch（=1トランザクション）で消す（DATA-001）。
  // 独立した2 write だと、間で落ちたとき「ヘッダは残るが明細だけ消えた」状態になり、
  // 一覧には出るのに中身が空、という R-001 と同じ見え方を作る。
  // 記録帳（REC-001 段2）: 発注を消したこと（日付と明細の数）。発注の保存は入力中から何度も走るので記録しない（完了で記録する）
  let ledger: D1PreparedStatement[] = []
  if (actor) {
    let date: string | null = null, lines: number | null = null
    try {
      date = (await db.prepare('SELECT order_date FROM orders WHERE id = ? AND shop_code = ?').bind(id, code).first<Pick<OrderRow, 'order_date'>>())?.order_date ?? null
      lines = Number((await db.prepare('SELECT COUNT(*) AS n FROM order_lines WHERE order_id = ? AND shop_code = ?').bind(id, code).first<{ n: number }>())?.n ?? 0)
    } catch (_) { /* 読めなくても消すことは止めない */ }
    ledger = _ledgerStmts(db, code, actor, [{ target: 'order', targetId: id, action: 'purge',
      changes: { date: [date, null], lines: [lines, null] } }],
    { sql: 'SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM orders WHERE id = ? AND shop_code = ?)', binds: [id, code] })
  }
  try {
    await batchWithLog(db, [
      db.prepare('DELETE FROM order_lines WHERE order_id = ? AND shop_code = ?').bind(id, code),
      db.prepare('DELETE FROM orders WHERE id = ? AND shop_code = ?').bind(id, code),
    ], ledger)
  } catch (e) {
    console.error('[storeHandler] order delete batch failed:', code, id, getField(e, 'message') ?? e)
    return { _status: 503, code: 'order_delete_failed', retryable: true, error: '削除できませんでした' }
  }
  return { ok: true }
}
