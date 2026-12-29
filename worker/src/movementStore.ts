// 入出庫の読み書き（movements・movement_lines）。storeHandler.js から移した（REF-001）。経路とテストは storeHandler.js から今のまま読む
import { batchWithLog, _ledgerStmts } from './changeLog.js'
import type { LogActor } from './changeLog.js'
import { itemIdMapJson, itemIdFromMapSql } from './itemId.js'
import { _now, clampClientIso, _sinceDate } from './workerUtils.js'
import { _tooLarge } from './storeLimits.js'
import {
  MAX_LINES_PER_REQUEST, MAX_INGREDIENT_LEN, MAX_UNIT_LEN, MAX_NOTE_LEN, MAX_MOVEMENT_BY_LEN, MOVEMENT_RESTORE_WINDOW_MS,
  MAX_MOVEMENT_QTY, MAX_DEVICE_ID_LEN, MOVEMENT_ROWS_PER_STATEMENT,
} from './constants.js'
import { parseClientId, parseDate, parseQty, parseEnum, text, chunk, valueRows, isValidDate } from './validate.js'
import { dotField, getField } from './unknownField.js'
import type { MovementRow, MovementLineRow } from './d1Rows.js'

/** 一覧に返す入出庫の明細1行 */
interface MoveLineOut { item: string, qty: number, unit: string, lotDate?: string, lotKind?: 'exp' | 'buy' }
/** 確かめた入出庫の明細1行（書く前） */
interface MoveLineIn { item: string, qty: number, unit: string, lotDate: string | null, lotKind: 'exp' | 'buy' | null, itemId: unknown }
/** 指紋に入れる明細 */
interface DigestLine { item: string, qty: unknown, unit?: string | null, lotDate?: string | null, lotKind?: string | null }
/** 入出庫の今の中身の指紋（記録帳の前の値） */
interface MoveDigest { digest: string, type: string, date: string, lines: number }

// 入出庫レコードの正は D1。理論在庫はクライアントが棚卸＋movement_lines から算出する。

// GET /store/:code/movements?sinceDays=400
// 直近 sinceDays 日ぶんの入出庫レコードを新しい順で返す（クライアントの applyRemoteMovements 用）。
export async function handleMovementsGet(db: D1Database, code: string, sinceDays: unknown) {
  const since = _sinceDate(sinceDays, 400)

  const heads = (await db.prepare(
    'SELECT id, move_date, type, note, order_id, saved_at, deleted_at, created_by, created_by_id FROM movements WHERE shop_code = ? AND move_date >= ? ORDER BY move_date DESC LIMIT 1000'
  ).bind(code, since).all<Pick<MovementRow, 'id' | 'move_date' | 'type' | 'note' | 'order_id' | 'saved_at' | 'deleted_at' | 'created_by' | 'created_by_id'>>()).results ?? []
  if (heads.length === 0) return []

  const lineRows = (await db.prepare(
    'SELECT movement_id, item, qty, unit, lot_date, lot_kind FROM movement_lines WHERE shop_code = ? AND move_date >= ?'
  ).bind(code, since).all<Pick<MovementLineRow, 'movement_id' | 'item' | 'qty' | 'unit' | 'lot_date' | 'lot_kind'>>()).results ?? []

  // Map で持つ（{} だと ID が constructor・__proto__ などのとき Object の項目に当たって落ちる・BUG-004）
  const byMove = new Map<string, MoveLineOut[]>()
  for (const l of lineRows) {
    const list = byMove.get(l.movement_id) ?? []
    byMove.set(l.movement_id, list)
    list.push({
      item: l.item,
      qty:  l.qty,
      unit: l.unit ?? '',
      // 入庫の日付（期限・買った日。migration 0034）。入れていない行には付けない
      ...(l.lot_date ? { lotDate: l.lot_date, lotKind: l.lot_kind === 'exp' ? 'exp' : 'buy' } : {}),
    })
  }

  return heads.map(h => ({
    id:      h.id,
    date:    h.move_date,
    type:    h.type === 'out' ? 'out' : 'in',
    note:    h.note ?? '',
    orderId: h.order_id ?? null,
    savedAt: h.saved_at,
    deletedAt: h.deleted_at ?? null,      // 取り消し済み（理論在庫には数えない・24時間は元に戻せる）
    by:      h.created_by || null,
    byId:    h.created_by_id || null,
    lines:   byMove.get(h.id) ?? [],
  }))
}

// POST /store/:code/movements  body: 入出庫レコード { id, date, type, note, orderId, savedAt, lines[] }
// 同一 id の再送は冪等（行を貼り直す）。
/** 入出庫の中身の指紋（REC-001 段2）。日付・種別・メモ・明細（並びによらない） */
async function _movementDigest(date: string, type: string, note: string | null | undefined, lines: readonly DigestLine[]): Promise<string> {
  const rows = lines.map(l => [l.item, Number(l.qty), l.unit ?? '', l.lotDate ?? null, l.lotKind ?? null])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([date, type, note ?? '', rows])))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}
async function _movementDigestFromDb(db: D1Database, code: string, id: string): Promise<MoveDigest | null> {
  try { return await _movementDigestRead(db, code, id) } catch (e) { console.warn('[change_log] movement digest skipped:', getField(e, 'message') ?? e); return null }
}
async function _movementDigestRead(db: D1Database, code: string, id: string): Promise<MoveDigest | null> {
  const head = await db.prepare('SELECT move_date, type, note FROM movements WHERE id = ? AND shop_code = ?').bind(id, code).first<Pick<MovementRow, 'move_date' | 'type' | 'note'>>()
  if (!head) return null
  const r = await db.prepare('SELECT item, qty, unit, lot_date, lot_kind FROM movement_lines WHERE movement_id = ? AND shop_code = ?').bind(id, code).all<Pick<MovementLineRow, 'item' | 'qty' | 'unit' | 'lot_date' | 'lot_kind'>>()
  const lines = (r?.results ?? []).map(l => ({ item: l.item, qty: l.qty, unit: l.unit, lotDate: l.lot_date, lotKind: l.lot_kind }))
  return { digest: await _movementDigest(head.move_date, head.type, head.note, lines), type: head.type, date: head.move_date, lines: lines.length }
}

type Fail = { _status: number, code?: string, error: string }
type Field = (k: string) => unknown

/** 入出庫の頭（ID・日付・種別）。合わなければ断る応答 */
function _moveHead(f: Field, now: string): { moveId: string, date: string, type: 'in' | 'out' } | Fail {
  const rawId = parseClientId(f('id'))
  if (rawId === undefined) return { _status: 400, code: 'invalid_id', error: 'IDの形式が不正です' }
  const date = parseDate(f('date'), now.slice(0, 10))
  if (date === null) return { _status: 400, code: 'invalid_date', error: '日付の形式が不正です' }
  // 種別は入庫/出庫のどちらかでなければならない。旧実装は 'out' 以外をすべて 'in' に
  // していたため、typo や欠落した種別が「入庫」として理論在庫へ加算されていた。
  const type = parseEnum(f('type'), ['in', 'out'])
  if (!type) return { _status: 400, code: 'invalid_type', error: '入出庫の種別が不正です' }
  return { moveId: rawId ?? crypto.randomUUID(), date, type }
}

/**
 * 出庫は発注紐付けを持たない。入庫の orderId は形式不正なら拒否する
 * （`?? null` で黙って紐付けを外すと、発注の消込状態が実態とずれる）。
 */
function _linkedOrder(f: Field, type: 'in' | 'out'): { linkedOrderId: string | null } | Fail {
  const parsedOrderId = parseClientId(f('orderId'))
  if (parsedOrderId === undefined) return { _status: 400, code: 'invalid_id', error: '発注IDの形式が不正です' }
  return { linkedOrderId: type === 'in' ? parsedOrderId : null }
}

/** 入庫の日付（期限・買った日。migration 0034）。出庫は持たない。形の崩れた日付は false */
function _lotOf(type: 'in' | 'out', g: Field): { lotDate: string | null, lotKind: 'exp' | 'buy' | null } | false {
  const rawLot = g('lotDate')
  if (type !== 'in' || rawLot == null || rawLot === '') return { lotDate: null, lotKind: null }
  if (!isValidDate(rawLot)) return false
  return { lotDate: rawLot, lotKind: g('lotKind') === 'exp' ? 'exp' : 'buy' }
}

/**
 * 明細。数量0・負数の入出庫は記録の意味がないため拒否する。
 * 従来は filter で黙って捨てていたので、送った側は成功したと誤解していた。
 */
function _moveLines(rawLines: unknown, type: 'in' | 'out'): MoveLineIn[] | Fail {
  if (!Array.isArray(rawLines)) return { _status: 400, error: '入出庫行がありません' }
  if (rawLines.length > MAX_LINES_PER_REQUEST) return { _status: 413, error: '入出庫行が多すぎます' }
  const clean: MoveLineIn[] = []
  for (const l of rawLines) {
    const g = (k: string): unknown => getField(l, k)
    const item = text(g('item'), MAX_INGREDIENT_LEN)
    if (!item) continue
    const qty = parseQty(g('qty'), { min: Number.MIN_VALUE, max: MAX_MOVEMENT_QTY })
    if (qty === null) return { _status: 400, code: 'invalid_qty', error: `数量が不正です: ${item}` }
    const lot = _lotOf(type, g)
    if (!lot) return { _status: 400, code: 'invalid_date', error: `日付の形式が不正です: ${item}` }
    clean.push({ item, qty, unit: text(g('unit'), MAX_UNIT_LEN), ...lot, itemId: g('itemId') })
  }
  return clean.length ? clean : { _status: 400, error: '有効な入出庫行がありません' }
}

/**
 * 取り消し（deletedAt あり）と元に戻す（deletedAt なし）。記録は消さずに印だけ付け外す（migration 0019）。
 * 取り消した時刻はサーバーが決める（端末の時計に頼らない）。既に取り消し済みならその時刻を保つ。
 * 元に戻せるのは取り消しから24時間以内（User決定 2026-10-03）。過ぎたら拒否する。
 */
function _voidAt(f: Field, owner: Pick<MovementRow, 'deleted_at'> | null, now: string): { deletedAt: string | null } | Fail {
  const rawDeleted = f('deletedAt')
  if (rawDeleted != null && rawDeleted !== '') return { deletedAt: owner?.deleted_at || now }
  const at = owner?.deleted_at ? Date.parse(owner.deleted_at) : NaN
  if (Number.isFinite(at) && Date.now() - at > MOVEMENT_RESTORE_WINDOW_MS) {
    return { _status: 409, code: 'restore_expired', error: '取り消してから24時間を過ぎたため、元に戻せません' }
  }
  return { deletedAt: null }
}

interface MoveWrite { code: string, moveId: string, date: string, type: 'in' | 'out', linkedOrderId: string | null, deletedAt: string | null, now: string }

/**
 * ヘッダの文。upsert に WHERE を足した。SELECT 後に別店舗が同じ id を作る競合で、
 * 他店のヘッダを上書きできてしまう隙間が残っていた（handleOrderCreate と同じ形へ揃える）。
 */
function _headStatement(db: D1Database, w: MoveWrite, f: Field): D1PreparedStatement {
  const { code, moveId, date, type, linkedOrderId, deletedAt, now } = w
  const createdBy = text(f('by'), MAX_MOVEMENT_BY_LEN)
  const createdById = text(f('byId'), MAX_DEVICE_ID_LEN)
  return db.prepare(`
    INSERT INTO movements (id, shop_code, move_date, type, note, order_id, saved_at, deleted_at, created_by, created_by_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET move_date = excluded.move_date, type = excluded.type, note = excluded.note, order_id = excluded.order_id,
      deleted_at = excluded.deleted_at,
      created_by    = CASE WHEN excluded.created_by <> '' THEN excluded.created_by    ELSE movements.created_by    END,
      created_by_id = CASE WHEN excluded.created_by <> '' THEN excluded.created_by_id ELSE movements.created_by_id END
    WHERE movements.shop_code = excluded.shop_code
  `).bind(moveId, code, date, type, text(f('note'), MAX_NOTE_LEN), linkedOrderId, clampClientIso(f('savedAt') ?? now), deletedAt, createdBy, createdById || null)
}

/** 明細は複数行を1文へまとめる（D1の queries/invocation 対策・constants.ts 参照）。持ち主の確認は JOIN 元の movements 絞り込みが担う */
function _lineStatements(db: D1Database, { code, moveId, date, now }: MoveWrite, clean: MoveLineIn[]): D1PreparedStatement[] {
  return chunk(clean, MOVEMENT_ROWS_PER_STATEMENT).map(group => {
    const { sql: values, col } = valueRows(group.length, ['item', 'qty', 'unit', 'lotDate', 'lotKind'])
    const binds: unknown[] = [date, itemIdMapJson(group, code), now]
    for (const l of group) binds.push(l.item, l.qty, l.unit, l.lotDate, l.lotKind)
    binds.push(moveId, code)
    return db.prepare(`
      INSERT INTO movement_lines (movement_id, shop_code, move_date, item_id, item, qty, unit, lot_date, lot_kind, created_at)
      SELECT m.id, m.shop_code, ?, ${itemIdFromMapSql(col.item)}, ${col.item}, ${col.qty}, ${col.unit}, ${col.lotDate}, ${col.lotKind}, ?
      FROM movements m, (VALUES ${values}) v
      WHERE m.id = ? AND m.shop_code = ?
    `).bind(...binds)
  })
}

type Owner = Pick<MovementRow, 'shop_code' | 'deleted_at'> | null
/** 記録帳の動き: 記録した・直した・取り消した・戻した。中身が同じ送り直しは null */
function _ledgerAction(owner: Owner, deletedAt: string | null, sameDigest: boolean): 'create' | 'delete' | 'restore' | 'edit' | null {
  if (!owner) return deletedAt ? null : 'create'
  if (deletedAt && !owner.deleted_at) return 'delete'
  if (!deletedAt && owner.deleted_at) return 'restore'
  return sameDigest ? null : 'edit'
}

/** 記録帳（REC-001 段2）の文 */
async function _movementLedger(db: D1Database, w: MoveWrite, { actor, owner, note, clean }: { actor: LogActor, owner: Owner, note: string, clean: MoveLineIn[] }): Promise<D1PreparedStatement[]> {
  const { code, moveId, date, type } = w
  const digest = await _movementDigest(date, type, note, clean)
  const before = owner ? await _movementDigestFromDb(db, code, moveId) : null
  const action = _ledgerAction(owner, w.deletedAt, before?.digest === digest)
  if (!action) return []
  return _ledgerStmts(db, code, actor, [{ target: 'movement', targetId: moveId, action,
    changes: { type: [before?.type ?? null, type], date: [before?.date ?? null, date], lines: [before?.lines ?? null, clean.length], digest: [before?.digest ?? null, digest] } }],
  { sql: 'SELECT 1 FROM movements WHERE id = ? AND shop_code = ?', binds: [moveId, code] })
}

export async function handleMovementCreate(db: D1Database, code: string, body: unknown = {}, { actor = null }: { actor?: LogActor | null } = {}) {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }
  const now = _now()
  // 今の動きのまま: 本文が null なら読めずに落ちる（dotField は JS の本文.項目 と同じ）
  const f = (k: string): unknown => dotField(body, k)
  const head = _moveHead(f, now)
  if ('error' in head) return head
  const clean = _moveLines(f('lines'), head.type)
  if ('error' in clean) return clean
  const order = _linkedOrder(f, head.type)
  if ('error' in order) return order
  const { moveId } = head
  // テナント境界: movements.id はグローバル PK。既存 id が別店舗のものなら拒否し、
  // 他店の入出庫ヘッダ（日付/種別/メモ/発注ID）を書き換えられないようにする。
  // 同一店舗の再送はこのチェックを通り、下の upsert で冪等に貼り直す。
  const owner = await db.prepare('SELECT shop_code, deleted_at FROM movements WHERE id = ?').bind(moveId).first<Pick<MovementRow, 'shop_code' | 'deleted_at'>>()
  if (owner && owner.shop_code !== code) return { _status: 409, error: '保存できませんでした' }
  const voided = _voidAt(f, owner, now)
  if ('error' in voided) return voided
  const w: MoveWrite = { code, ...head, ...order, deletedAt: voided.deletedAt, now }
  // ヘッダ・明細削除・明細追加を1つの batch（=1トランザクション）で書く（DATA-001）。
  // 明細を消してからヘッダを書いていたため、間で落ちると明細だけ消えた状態が残った。
  const delStmt = db.prepare('DELETE FROM movement_lines WHERE movement_id = ? AND shop_code = ?').bind(moveId, code)
  const ledger = actor ? await _movementLedger(db, w, { actor, owner, note: text(f('note'), MAX_NOTE_LEN), clean }) : []
  let results: D1Result[] | undefined
  try {
    results = await batchWithLog(db, [_headStatement(db, w, f), delStmt, ..._lineStatements(db, w, clean)], ledger)
  } catch (e) {
    console.error('[storeHandler] movement create batch failed:', code, moveId, getField(e, 'message') ?? e)
    return { _status: 503, code: 'movement_save_failed', retryable: true, error: '保存できませんでした' }
  }
  const headWrite = results?.[0]
  if (headWrite?.success !== true || headWrite?.meta?.changes !== 1) return { _status: 409, error: '保存できませんでした' }
  return { ok: true, id: moveId }
}

// DELETE /store/:code/movements/:id
export async function handleMovementDelete(db: D1Database, code: string, id: string, { actor = null }: { actor?: LogActor | null } = {}) {
  // 不存在と他店舗所有を同じ404にして、idの存在有無を別店舗へ開示しない（handleOrderDeleteと同じ形）。
  const owner = await db.prepare('SELECT shop_code FROM movements WHERE id = ?').bind(id).first<Pick<MovementRow, 'shop_code'>>()
  if (!owner || owner.shop_code !== code) {
    return { _status: 404, code: 'movement_not_found', error: '入出庫が見つかりません' }
  }

  // 明細とヘッダを1 batch で消す（DATA-001）。順序が逆でも部分状態を残さない。
  // 記録帳（REC-001 段2）: 消したこと（消す前の中身の指紋）
  const before = actor ? await _movementDigestFromDb(db, code, id) : null
  const ledger = before ? _ledgerStmts(db, code, actor, [{ target: 'movement', targetId: id, action: 'purge',
    changes: { type: [before.type, null], date: [before.date, null], lines: [before.lines, null], digest: [before.digest, null] } }],
  { sql: 'SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM movements WHERE id = ? AND shop_code = ?)', binds: [id, code] }) : []
  try {
    await batchWithLog(db, [
      db.prepare('DELETE FROM movement_lines WHERE movement_id = ? AND shop_code = ?').bind(id, code),
      db.prepare('DELETE FROM movements WHERE id = ? AND shop_code = ?').bind(id, code),
    ], ledger)
  } catch (e) {
    console.error('[storeHandler] movement delete batch failed:', code, id, getField(e, 'message') ?? e)
    return { _status: 503, code: 'movement_delete_failed', retryable: true, error: '削除できませんでした' }
  }
  return { ok: true }
}
