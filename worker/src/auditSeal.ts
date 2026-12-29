// 完了した棚卸の操作ログを、記録の封の鎖に入れる（REC-004）。
//
// 操作ログ（session_audit）は件数が多く、変更の記録（change_log）には1件ずつ入れない。
// 代わりに、棚卸が完了したら、その棚卸の操作ログ全体の指紋を change_log へ1行（target 'session'・action 'seal'）足す。
// この行は毎時の封（ledgerSeal.js）で鎖に入る。
// 指紋の範囲は「その時点までに届いた行」（created_at ≤ upto）。あとから届いた行は前の指紋を変えず、毎時の処理が次の指紋に入れる。
// 再開して完了し直したら、その完了の後にもう一度足す。
// 端末（管理者）は封の行を読み直すときに、この棚卸の操作ログを読んで指紋を計算し直す（useLedgerCheck.js）。
import { auditDigest } from '../../shared/auditDigest.js'
import type { AuditDigestRow } from '../../shared/auditDigest.js'
import { logStatements } from './changeLog.js'
import type { SessionAuditRow } from './d1Rows.js'
import { getField } from './unknownField.js'

/** 指紋に使う session_audit の列 */
export type AuditSealSource = Pick<SessionAuditRow, 'id' | 'item_name' | 'action' | 'delta' | 'total_qty' | 'unit' | 'entered_by' | 'entered_by_id' | 'at'>

const PER_RUN = 50                                   // 1回の定期処理で封にする棚卸の数（全店あわせて）
const MAX_ROWS = 5000                                // GET /audit と同じ上限。超える棚卸は指紋にしない
const WINDOW_MS = 30 * 24 * 60 * 60 * 1000           // 定期処理が見る完了の範囲（完了から30日）

const _missing = (e: unknown): boolean => /no such table:\s*(change_log|session_audit|session_completions)/i.test(String(getField(e, 'message') ?? e))

/** 行（D1 の形）→ 指紋の形 */
export const auditSealRow = (r: AuditSealSource): AuditDigestRow => ({
  id: r.id, item: r.item_name, action: r.action, delta: r.delta, totalQty: r.total_qty,
  unit: r.unit, enteredBy: r.entered_by, enteredById: r.entered_by_id, at: r.at,
})

/** 1つの棚卸の、いまの操作ログの指紋を記録帳へ足す。足したら true */
export async function sealSessionAudit(db: D1Database, code: string, sessionId: string, nowIso: string = new Date().toISOString()): Promise<boolean> {
  const rows = (await db.prepare(`
    SELECT id, item_name, action, delta, total_qty, unit, entered_by, entered_by_id, at FROM session_audit
    WHERE shop_code = ? AND session_id = ? AND created_at <= ? LIMIT ?`)
    .bind(code, sessionId, nowIso, MAX_ROWS + 1).all<AuditSealSource>())?.results ?? []
  if (!rows.length) return false
  // 多すぎる棚卸は指紋にしない（件数だけの印。次からは増えた分が来たときだけ選ばれる）
  const digest = rows.length > MAX_ROWS ? null : await auditDigest(rows.map(auditSealRow))
  await db.batch(logStatements(db, code, null, [{ target: 'session', targetId: sessionId, action: 'seal',
    changes: { count: [null, rows.length], upto: [null, nowIso], digest: [null, digest] } }], { nowIso: nowIso }))
  return digest !== null
}

// 「完了した棚卸で、その完了の後の最後の指紋に入っていない行がある」
const _UNSEALED = `EXISTS (SELECT 1 FROM session_audit a WHERE a.shop_code = c.shop_code AND a.session_id = c.session_id
  AND a.created_at > COALESCE((SELECT MAX(json_extract(l.changes_json, '$.upto[1]')) FROM change_log l
    WHERE l.shop_code = c.shop_code AND l.target = 'session' AND l.target_id = c.session_id
      AND l.action = 'seal' AND l.at >= c.completed_at), ''))`

/** 完了の直後に呼ぶ（index.js）。まだ指紋に入っていない行があるときだけ足す（同じ完了の送り直しでは足さない） */
export async function sealCompletedSession(db: D1Database, code: string, sessionId: string, nowIso: string = new Date().toISOString()): Promise<boolean> {
  try {
    const need = await db.prepare(`SELECT 1 AS x FROM session_completions c
      WHERE c.shop_code = ? AND c.session_id = ? AND ${_UNSEALED}`).bind(code, sessionId).first()
    return need ? await sealSessionAudit(db, code, sessionId, nowIso) : false
  } catch (e) { if (_missing(e)) return false; throw e }
}

/**
 * 完了した棚卸の操作ログのうち、まだ指紋に入っていない行（その完了の後の最後の指紋の upto より後に届いた行）があれば、
 * もう一度指紋を足す。完了の直後は完了の要求が足す（index.js）。ここは、その後に遅れて届いた行と、足し損ねた分の拾い直し。
 */
export async function sealSessionAudits(
  db: D1Database, { nowMs = Date.now(), perRun = PER_RUN, windowMs = WINDOW_MS }: { nowMs?: number, perRun?: number, windowMs?: number } = {},
): Promise<{ sealed: number }> {
  const since = new Date(nowMs - windowMs).toISOString()
  let list: { shop_code: string, session_id: string }[]
  try {
    list = (await db.prepare(`
      SELECT c.shop_code, c.session_id FROM session_completions c
      JOIN sessions s ON s.id = c.session_id AND s.shop_code = c.shop_code
      WHERE c.completed_at >= ? AND s.status = 'completed' AND s.import_batch_id IS NULL
        AND ${_UNSEALED}
      ORDER BY c.completed_at LIMIT ?`).bind(since, perRun).all<{ shop_code: string, session_id: string }>())?.results ?? []
  } catch (e) { if (_missing(e)) return { sealed: 0 }; throw e }

  const now = new Date(nowMs).toISOString()
  let sealed = 0
  for (const s of list) if (await sealSessionAudit(db, s.shop_code, s.session_id, now)) sealed++
  return { sealed }
}
