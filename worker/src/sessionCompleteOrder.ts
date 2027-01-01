// 発注セッションの完了（sessionComplete.ts から移した）
import { batchWithLog, _ledgerStmts } from './changeLog.js'
import type { LogActor } from './changeLog.js'
import { completionClaimExists } from './historyStore.js'
import { _orderWrite } from './orderStore.js'
import type { OrderWrite } from './orderStore.js'
import { MAX_LINES_PER_REQUEST } from './constants.js'
import { parseCount } from './validate.js'
import { getField, spreadOf } from './unknownField.js'
import { _completionFingerprint, _claimFailureReason, _settledCompletion } from './completionClaim.js'

type Fail = { _status: number, code?: string, error: string }
type Written = Extract<OrderWrite, { orderId: string }>

/** 発注に棚卸の snapshot・明細は持たせない。品目数（無ければ 0） */
function _orderCount(body: unknown): Fail | { itemCount: number } {
  const inventory = getField(body, 'inventory')
  if (getField(body, 'snapshot') != null) {
    return {
      _status: 400, code: 'snapshot_not_allowed',
      error: '発注セッションに棚卸のスナップショットは保存できません',
    }
  }
  if (inventory != null && typeof inventory === 'object' && Object.keys(inventory).length > 0) {
    return {
      _status: 400, code: 'snapshot_not_allowed',
      error: '発注セッションに棚卸の明細は保存できません',
    }
  }
  const parsed = parseCount(getField(body, 'itemCount'), MAX_LINES_PER_REQUEST)
  if (parsed === undefined) return { _status: 400, code: 'invalid_count', error: '品目数が不正です' }
  return { itemCount: parsed ?? 0 }
}

/**
 * 発注の記録（orders / order_lines）を**完了と同じトランザクション**で確定する（User報告 2026-09-30）。
 * 以前は入力のたびの保存（POST /orders）だけに頼り、完了はセッションの状態しか書かなかった。
 * 保存が届かないまま完了すると「完了した発注」なのに記録が無い（本番で9件中8件）状態が残った。
 * order を持たない要求（旧版の端末）はこれまでどおりセッションだけを完了する（write は null）。
 */
async function _orderRecord(db: D1Database, { code, sessionId, now }: { code: string, sessionId: string, now: string }, order: unknown): Promise<Fail | { write: Written | null }> {
  if (order == null) return { write: null }
  if (typeof order !== 'object' || Array.isArray(order)) {
    return { _status: 400, code: 'invalid_order', error: '発注の記録の形式が不正です' }
  }
  const orderLines = getField(order, 'lines')
  if (!Array.isArray(orderLines) || orderLines.length === 0) return { write: null }
  const written = await _orderWrite(db, code, { ...spreadOf(order), sessionId }, now)
  if ('error' in written) return written.error
  return { write: written }
}

/** claim・セッションの完了・発注の記録・記録帳を1つの batch で */
function _orderBatch(
  db: D1Database, { code, sessionId, now, fingerprint, itemCount, actor }: { code: string, sessionId: string, now: string, fingerprint: string, itemCount: number, actor: LogActor | null },
  orderWrite: Written | null,
): Promise<D1Result[]> {
  const claimExists = completionClaimExists(code, sessionId, fingerprint)
  return batchWithLog(db, [
    db.prepare(`
      INSERT INTO session_completions
        (shop_code, session_id, fingerprint, type, taken_at, item_count, total_value, completed_at)
      SELECT ?, ?, ?, 'order', NULL, ?, NULL, ?
      WHERE EXISTS (
        SELECT 1 FROM sessions s
        WHERE s.id = ? AND s.shop_code = ? AND s.deleted_at IS NULL AND s.status <> 'completed'
      )
    `).bind(code, sessionId, fingerprint, itemCount, now, sessionId, code),
    db.prepare(`
      UPDATE sessions SET status = 'completed', ended_at = ?, item_count = ?
      WHERE id = ? AND shop_code = ? AND deleted_at IS NULL AND ${claimExists.sql}
    `).bind(now, itemCount, sessionId, code, ...claimExists.binds),
    // 失敗すれば batch ごと巻き戻る＝「完了したのに記録が無い」を作らない
    ...(orderWrite ? orderWrite.statements : []),
  ],
  // 記録帳: 発注の完了と中身の指紋（REC-001 段2）。claim が取れたときだけ
  _ledgerStmts(db, code, actor, [{ target: 'session', targetId: sessionId, action: 'complete',
    changes: { type: [null, 'order'], count: [null, itemCount], digest: [null, fingerprint] } }],
  { sql: `SELECT 1 WHERE ${claimExists.sql}`, binds: claimExists.binds }))
}

/** 指紋に入れる発注の明細（単価・小計は持たない） */
const _fingerprintRows = (w: Written | null) => (w ? w.lines.map(l => ({ item: l.item, qty: l.qty, unit: l.unit, price: null, value: null })) : [])

/** claim が取れていない・完了を書けていないなら断る応答（別要求が同じ内容で確定していればその結果） */
async function _orderWritten(db: D1Database, { code, sessionId, fingerprint }: { code: string, sessionId: string, fingerprint: string }, results: D1Result[]) {
  if (results[0]?.meta?.changes !== 1) {
    const raced = await _settledCompletion(db, code, sessionId, fingerprint, {
      type: 'order', requireHistory: false,
    })
    if (raced) return raced
    return await _claimFailureReason(db, code, sessionId)
  }
  if (results[1]?.meta?.changes !== 1) {
    return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  }
  return null
}

/**
 * 発注セッションの完了。`store_history` も `inventory_lines` も書かない。
 * 確定は claim（migration 0016）が持ち、同じ `itemCount` の再送だけを冪等成功にする。
 */
export async function _completeOrderSession(
  db: D1Database, { code, sessionId }: { code: string, sessionId: string }, body: unknown, now: string, actor: LogActor | null = null,
) {
  const counted = _orderCount(body)
  if ('error' in counted) return counted
  const { itemCount } = counted
  const ow = await _orderRecord(db, { code, sessionId, now }, getField(body, 'order'))
  if ('error' in ow) return ow
  const orderWrite = ow.write

  const fingerprint = await _completionFingerprint({ type: 'order', date: null, itemCount, totalValue: null, rows: _fingerprintRows(orderWrite) })

  const settled = await _settledCompletion(db, code, sessionId, fingerprint, {
    type: 'order', requireHistory: false,
  })
  if (settled) return settled

  let results: D1Result[]
  try {
    results = await _orderBatch(db, { code, sessionId, now, fingerprint, itemCount, actor }, orderWrite)
  } catch (e) {
    console.error('[storeHandler] order session complete failed:', code, sessionId, getField(e, 'message') ?? e)
    return { _status: 503, code: 'complete_failed', retryable: true, error: '完了を保存できませんでした' }
  }
  const bad = await _orderWritten(db, { code, sessionId, fingerprint }, results)
  if (bad) return bad

  return {
    ok: true, sessionId, type: 'order', itemCount, snapshotSaved: false,
    orderSaved: !!orderWrite && results[2]?.meta?.changes === 1,
    orderId: orderWrite?.orderId ?? null,
  }
}
