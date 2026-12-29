// 操作ログ（session_audit）の読み書き。storeHandler.js から移した（REF-001）。経路と RoomDO は storeHandler.js から今のまま読める
import { itemIdMapJson } from './itemId.js'
import { _now } from './workerUtils.js'
import { _tooLarge } from './storeLimits.js'
import {
  MAX_INGREDIENT_LEN, MAX_UNIT_LEN, MAX_INVENTORY_QTY, MAX_ID_LEN, MAX_DEVICE_NAME_LEN, MAX_DEVICE_ID_LEN,
  MAX_SNAPSHOT_LOG_ENTRIES, MAX_ENTRY_AT_MS, AUDIT_ROWS_PER_STATEMENT, MAX_AUDIT_PER_REQUEST,
} from './constants.js'
import { parseOptionalNumber, text, chunk } from './validate.js'
import { getField } from './unknownField.js'
import type { SessionAuditRow, SessionRow } from './d1Rows.js'

type AuditGetRow = Pick<SessionAuditRow, 'id' | 'item_name' | 'action' | 'delta' | 'total_qty' | 'unit' | 'entered_by' | 'entered_by_id' | 'at' | 'created_at'>

// ── 操作ログ（変更履歴・migration 0017）─────────────────────────────────────
//
// 「誰が・何を・いつ変えたか」の記録。参加者別の重複カウントと品目ごとの履歴の正本。
// 進行中の記録が1台の端末にも Durable Object の生存期間にも依存しないよう、D1 に持つ。
//
// 設計上の約束:
//   - `id` は端末/DO が発行する監査エントリID。PRIMARY KEY にして **再送しても重複しない**
//     （INSERT OR IGNORE）。端末は失敗時にそのまま送り直せる。
//   - `at` は端末時計。順序の根拠にはせず表示にだけ使う。並べ替えは at → id で安定させる。
//   - **記録の保存が棚卸そのものを止めてはならない。** 呼び出し側は失敗を握りつぶし、
//     端末のキューに残して後で送り直す。

/** 操作ログの1行（確かめた後） */
export interface AuditRow {
  id: string
  item: string
  itemId: unknown
  action: string
  delta: number | null
  totalQty: number | null
  unit: string
  by: string
  byId: string
  at: number
}

function _auditRow(e: unknown, now: string): AuditRow | null {
  const f = (k: string): unknown => getField(e, k)
  const id   = text(f('id'), MAX_ID_LEN)
  const item = text(f('ingredient') ?? f('item'), MAX_INGREDIENT_LEN)
  const action = text(f('action'), 32)
  if (!id || !item || !action) return null
  const at = parseOptionalNumber(f('at') ?? f('timestamp'), { min: 0, max: MAX_ENTRY_AT_MS })
  return {
    id,
    item,
    itemId:   f('itemId'),   // 形を検めて使う（itemIdMapJson）
    action,
    delta:    parseOptionalNumber(f('delta'),    { min: -MAX_INVENTORY_QTY, max: MAX_INVENTORY_QTY }) ?? null,
    totalQty: parseOptionalNumber(f('totalQty'), { min: -MAX_INVENTORY_QTY, max: MAX_INVENTORY_QTY }) ?? null,
    unit:     text(f('unit'), MAX_UNIT_LEN),
    by:       text(f('enteredBy'), MAX_DEVICE_NAME_LEN),
    byId:     text(f('enteredById'), MAX_DEVICE_ID_LEN),
    at:       typeof at === 'number' ? at : (Date.parse(now) || 0),
  }
}

/**
 * 操作ログの行を INSERT OR IGNORE する文を作る（端末の送信と RoomDO の直接書き込みで共通）。
 * 複数行を1文へまとめる（D1の queries/invocation 対策・constants.ts 参照）。同じ id の再送は黙って無視される（＝冪等）。
 * requireSession: その店のセッション行があるときだけ書く（RoomDO は持ち主の確認を別に読まないので SQL で絞る）。
 */
export function auditInsertStatements(
  db: D1Database, { code, sessionId }: { code: string, sessionId: string }, rows: readonly AuditRow[], now: string,
  { requireSession = false }: { requireSession?: boolean } = {},
): D1PreparedStatement[] {
  return chunk(rows, AUDIT_ROWS_PER_STATEMENT).map(group => {
    const ids: unknown = JSON.parse(itemIdMapJson(group, code))
    const binds: unknown[] = []
    for (const r of group) {
      binds.push(r.id, code, sessionId, r.item, getField(ids, r.item) ?? null, r.action, r.delta, r.totalQty, r.unit, r.by, r.byId, r.at, now)
    }
    const cols = '(id, shop_code, session_id, item_name, item_id, action, delta, total_qty, unit, entered_by, entered_by_id, at, created_at)'
    if (!requireSession) {
      const values = group.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')
      return db.prepare(`INSERT OR IGNORE INTO session_audit ${cols} VALUES ${values}`).bind(...binds)
    }
    const values = group.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')
    return db.prepare(`
      INSERT OR IGNORE INTO session_audit ${cols}
      SELECT * FROM (VALUES ${values})
      WHERE EXISTS (SELECT 1 FROM sessions WHERE id = ? AND shop_code = ?)
    `).bind(...binds, sessionId, code)
  })
}

/** RoomDO の監査エントリ（_appendAudit の形）を行にする。不正なものは null */
export function auditRowFromEntry(e: unknown, now: string): AuditRow | null { return _auditRow(e, now) }

// POST /store/:code/sessions/:id/audit  body: { entries: [...] }
export async function handleAuditAppend(db: D1Database, code: string, sessionId: string | null | undefined, body: unknown = {}) {
  if (!sessionId) return { _status: 400, code: 'invalid_session', error: 'セッションIDがありません' }
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }
  // 今の動きのまま: 本文が null なら読めずに落ちる（JS の body.entries と同じ）
  if (body === null) throw new TypeError("Cannot read properties of null (reading 'entries')")

  const entries = getField(body, 'entries')
  const raw: unknown[] | null = Array.isArray(entries) ? entries : null
  if (!raw) return { _status: 400, code: 'invalid_entries', error: '変更履歴がありません' }
  if (raw.length > MAX_AUDIT_PER_REQUEST) {
    return { _status: 413, code: 'too_many_entries', error: '変更履歴が多すぎます', limit: MAX_AUDIT_PER_REQUEST }
  }

  const now = _now()
  const rows: AuditRow[] = []
  const seen = new Set<string>()
  for (const e of raw) {
    const row = _auditRow(e, now)
    if (!row || seen.has(row.id)) continue   // 同じ要求の中の重複も落とす
    seen.add(row.id)
    rows.push(row)
  }
  if (rows.length === 0) return { ok: true, saved: 0 }

  // セッションの持ち主を確認する。他店舗のセッションへ記録を差し込ませない。
  const owner = await db.prepare('SELECT shop_code FROM sessions WHERE id = ?').bind(sessionId).first<Pick<SessionRow, 'shop_code'>>()
  if (!owner) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  if (owner.shop_code !== code) return { _status: 409, error: '保存できませんでした' }

  const stmts = auditInsertStatements(db, { code: code, sessionId: sessionId }, rows, now)

  try {
    await db.batch(stmts)
  } catch (e) {
    // 記録の保存が棚卸を止めてはならないので、client 側は再送で回復する。
    // table が無い（0017 未適用）場合もここに来る。
    console.error('[storeHandler] audit append failed:', code, sessionId, getField(e, 'message') ?? e)
    return { _status: 503, code: 'audit_append_failed', retryable: true, error: '変更履歴を保存できませんでした' }
  }
  return { ok: true, saved: rows.length }
}

// GET /store/:code/sessions/:id/audit
// 別端末から進行中・完了済みセッションの変更履歴を読む。
export async function handleAuditGet(db: D1Database, code: string, sessionId: string | null | undefined) {
  if (!sessionId) return { _status: 400, code: 'invalid_session', error: 'セッションIDがありません' }
  try {
    const rows = await db.prepare(`
      SELECT id, item_name, action, delta, total_qty, unit, entered_by, entered_by_id, at, created_at
      FROM session_audit
      WHERE shop_code = ? AND session_id = ?
      ORDER BY at ASC, id ASC
      LIMIT ?
    `).bind(code, sessionId, MAX_SNAPSHOT_LOG_ENTRIES).all<AuditGetRow>()
    return (rows.results ?? []).map(r => ({
      id:          r.id,
      ingredient:  r.item_name,
      action:      r.action,
      delta:       r.delta,
      totalQty:    r.total_qty,
      unit:        r.unit ?? '',
      enteredBy:   r.entered_by ?? '',
      enteredById: r.entered_by_id ?? '',
      timestamp:   r.at,
      createdAt:   r.created_at,   // 指紋（REC-004）の範囲を端末で絞るため
    }))
  } catch (e) {
    // 0017 未適用の環境では table が無い。履歴が読めないだけで画面は壊さない。
    console.error('[storeHandler] audit get failed:', code, sessionId, getField(e, 'message') ?? e)
    return []
  }
}
