// 完了した棚卸の操作ログを、記録の封の鎖に入れる（REC-004）。
//
// 操作ログ（session_audit）は件数が多く、変更の記録（change_log）には1件ずつ入れない。
// 代わりに、棚卸が完了して少し経ったら（ルームや端末から遅れて届く分を待つ）、その棚卸の操作ログ全体の指紋を
// change_log へ1行（target 'session'・action 'seal'）足す。この行は毎時の封（ledgerSeal.js）で鎖に入る。
// 指紋の範囲は「その時点までに届いた行」（created_at ≤ upto）。あとから届いた行は前の指紋を変えない。
// 再開して完了し直したら、その完了の後にもう一度足す。
// 端末（管理者）は封の行を読み直すときに、この棚卸の操作ログを読んで指紋を計算し直す（useLedgerCheck.js）。
import { auditDigest } from '../../shared/auditDigest.js'
import { logStatements } from './changeLog.js'

export const AUDIT_SEAL_DELAY_MS = 10 * 60 * 1000   // 完了からこれだけ待つ
const PER_RUN = 50                                   // 1回の定期処理で封にする棚卸の数（全店あわせて）
const MAX_ROWS = 5000                                // GET /audit と同じ上限。超える棚卸は指紋にしない

const _missing = e => /no such table:\s*(change_log|session_audit|session_completions)/i.test(String(e?.message ?? e))

/** 行（D1 の形）→ 指紋の形 */
export const auditSealRow = r => ({
  id: r.id, item: r.item_name, action: r.action, delta: r.delta, totalQty: r.total_qty,
  unit: r.unit, enteredBy: r.entered_by, enteredById: r.entered_by_id, at: r.at,
})

/**
 * 毎時: 完了して AUDIT_SEAL_DELAY_MS 経った棚卸のうち、その完了の後にまだ指紋を足していないものへ足す。
 * @returns {Promise<{ sealed: number }>}
 */
export async function sealSessionAudits(db, { nowMs = Date.now(), delayMs = AUDIT_SEAL_DELAY_MS, perRun = PER_RUN } = {}) {
  const cutoff = new Date(nowMs - delayMs).toISOString()
  let list
  try {
    list = (await db.prepare(`
      SELECT c.shop_code, c.session_id, c.completed_at FROM session_completions c
      JOIN sessions s ON s.id = c.session_id AND s.shop_code = c.shop_code
      WHERE s.status = 'completed' AND s.import_batch_id IS NULL AND c.completed_at <= ?
        AND EXISTS (SELECT 1 FROM session_audit a WHERE a.shop_code = c.shop_code AND a.session_id = c.session_id)
        AND NOT EXISTS (SELECT 1 FROM change_log l WHERE l.shop_code = c.shop_code AND l.target = 'session'
          AND l.target_id = c.session_id AND l.action = 'seal' AND l.at >= c.completed_at)
      ORDER BY c.completed_at LIMIT ?`).bind(cutoff, perRun).all())?.results ?? []
  } catch (e) { if (_missing(e)) return { sealed: 0 }; throw e }

  const now = new Date(nowMs).toISOString()
  let sealed = 0
  for (const s of list) {
    const rows = (await db.prepare(`
      SELECT id, item_name, action, delta, total_qty, unit, entered_by, entered_by_id, at FROM session_audit
      WHERE shop_code = ? AND session_id = ? AND created_at <= ? LIMIT ?`)
      .bind(s.shop_code, s.session_id, now, MAX_ROWS + 1).all())?.results ?? []
    if (!rows.length || rows.length > MAX_ROWS) {
      // 多すぎる棚卸は指紋にしない（次の回も選ばれないよう、件数だけの印を足す）
      if (rows.length > MAX_ROWS) {
        await db.batch(logStatements(db, s.shop_code, null, [{ target: 'session', targetId: s.session_id, action: 'seal',
          changes: { count: [null, rows.length], upto: [null, now], digest: [null, null] } }], now))
      }
      continue
    }
    const digest = await auditDigest(rows.map(auditSealRow))
    await db.batch(logStatements(db, s.shop_code, null, [{ target: 'session', targetId: s.session_id, action: 'seal',
      changes: { count: [null, rows.length], upto: [null, now], digest: [null, digest] } }], now))
    sealed++
  }
  return { sealed }
}
