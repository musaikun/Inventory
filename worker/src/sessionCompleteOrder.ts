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

/**
 * 発注セッションの完了。`store_history` も `inventory_lines` も書かない。
 * 確定は claim（migration 0016）が持ち、同じ `itemCount` の再送だけを冪等成功にする。
 */
export async function _completeOrderSession(
  db: D1Database, { code, sessionId }: { code: string, sessionId: string }, body: unknown, now: string, actor: LogActor | null = null,
) {
  const inventory = getField(body, 'inventory')
  const snapshot  = getField(body, 'snapshot')
  const rawCount  = getField(body, 'itemCount')
  if (snapshot != null) {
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

  const parsed = parseCount(rawCount, MAX_LINES_PER_REQUEST)
  if (parsed === undefined) return { _status: 400, code: 'invalid_count', error: '品目数が不正です' }
  const itemCount = parsed ?? 0

  // 発注の記録（orders / order_lines）を**完了と同じトランザクション**で確定する（User報告 2026-09-30）。
  // 以前は入力のたびの保存（POST /orders）だけに頼り、完了はセッションの状態しか書かなかった。
  // 保存が届かないまま完了すると「完了した発注」なのに記録が無い（本番で9件中8件）状態が残った。
  // order を持たない要求（旧版の端末）はこれまでどおりセッションだけを完了する。
  let orderWrite: Extract<OrderWrite, { orderId: string }> | null = null
  const order = getField(body, 'order')
  if (order != null) {
    if (typeof order !== 'object' || Array.isArray(order)) {
      return { _status: 400, code: 'invalid_order', error: '発注の記録の形式が不正です' }
    }
    const orderLines = getField(order, 'lines')
    if (Array.isArray(orderLines) && orderLines.length > 0) {
      const written = await _orderWrite(db, code, { ...spreadOf(order), sessionId }, now)
      if ('error' in written) return written.error
      orderWrite = written
    }
  }

  const fingerprint = await _completionFingerprint({
    type: 'order', date: null, itemCount, totalValue: null,
    rows: orderWrite ? orderWrite.lines.map(l => ({ item: l.item, qty: l.qty, unit: l.unit, price: null, value: null })) : [],
  })

  const settled = await _settledCompletion(db, code, sessionId, fingerprint, {
    type: 'order', requireHistory: false,
  })
  if (settled) return settled

  const claimExists = completionClaimExists(code, sessionId, fingerprint)

  let results: D1Result[]
  try {
    results = await batchWithLog(db, [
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
  } catch (e) {
    console.error('[storeHandler] order session complete failed:', code, sessionId, getField(e, 'message') ?? e)
    return { _status: 503, code: 'complete_failed', retryable: true, error: '完了を保存できませんでした' }
  }

  if (results?.[0]?.meta?.changes !== 1) {
    const raced = await _settledCompletion(db, code, sessionId, fingerprint, {
      type: 'order', requireHistory: false,
    })
    if (raced) return raced
    return await _claimFailureReason(db, code, sessionId)
  }
  if (results?.[1]?.meta?.changes !== 1) {
    return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  }

  return {
    ok: true, sessionId, type: 'order', itemCount, snapshotSaved: false,
    orderSaved: !!orderWrite && results?.[2]?.meta?.changes === 1,
    orderId: orderWrite?.orderId ?? null,
  }
}
