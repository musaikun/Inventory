// 完了の確定は1回だけ（DATA-002 再レビュー §3）: 意図の指紋・確定済みの読み直し・claim を取れなかった理由。sessionComplete.ts から移した
import { historyStampStatement, readStampResult } from './historyStore.js'
import type { SessionRow, SessionCompletionRow } from './d1Rows.js'

/**
 * fingerprint から**意図的に除外する** canonical snapshot の鍵。
 *
 * ここに挙げた項目だけは「違っていても同じ intent」とみなす。理由が無いものは足さない。
 *
 * - `savedAt`: server 時刻。要求のたびに必ず変わるため、含めると再送が常に別 intent になる。
 * - `activeMs`: 端末の計測時間。完了に失敗して同じ画面から再試行すると増えるため、
 *   含めると正当な再送が 409 になる。表示用の参考値で、棚卸の記録内容そのものではない。
 *
 * これ以外（`items` の全列 = 数量・単位・単価・小計に加え `code` / `flagged` / `category` /
 * `lotSize` / `prevMonth` / `tagA` / `tagB`、および `entryLog` / `auditLog` / `participants` /
 * `flaggedItems` / `axisNames` / `locked` / `itemCount` / `totalValue` / `date` / `sessionId` /
 * `type`）は**すべて fingerprint に含める**。保存対象なのに指紋から漏れていると、
 * その項目だけを変えた再送が「同じ intent」として replay 成功になり、
 * **サーバーは旧内容・端末は新内容**という食い違いを作る。
 */
const FINGERPRINT_EXCLUDED_SNAPSHOT_KEYS: readonly string[] = ['savedAt', 'activeMs']

/** 指紋に入れる明細の1行（発注は単価・小計を持たない） */
interface FingerprintRow { item: string, qty: number, unit: string | null, price: number | null, value: number | null }

/**
 * canonical intent の指紋。**server が検証・正規化した値だけ**から作る。
 *
 * client が送る fingerprint は受け取らない（改ざんで別内容の上書きが通ってしまう）。
 * stock では「保存する canonical snapshot そのもの」から上記の除外鍵を落としたものを使うため、
 * 保存対象が増えても指紋の対象が自動的に追随する。
 */
export async function _completionFingerprint(
  { type, date, itemCount, totalValue, rows = [], snapshot = null }:
  { type: 'stock' | 'order', date: string | null, itemCount: number, totalValue: number | null,
    rows?: readonly FingerprintRow[], snapshot?: Record<string, unknown> | null },
): Promise<string> {
  // canonical snapshot は server が固定の鍵順で組み立てるので、JSON 化は決定的。
  const stable = snapshot == null ? null : Object.fromEntries(
    Object.entries(snapshot).filter(([k]) => !FINGERPRINT_EXCLUDED_SNAPSHOT_KEYS.includes(k)),
  )
  const canonical = JSON.stringify({
    type, date, itemCount, totalValue: totalValue ?? null,
    rows: rows.map(r => [r.item, r.qty, r.unit ?? '', r.price, r.value]),
    snapshot: stable,
  })
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/**
 * claim を取れなかった原因を、実際の状態から確定させる。
 * セッションが消えていれば 404、それ以外は別内容での確定済みとして 409。
 */
export async function _claimFailureReason(db: D1Database, code: string, sessionId: string) {
  const row = await db.prepare(
    'SELECT status FROM sessions WHERE id = ? AND shop_code = ? AND deleted_at IS NULL'
  ).bind(sessionId, code).first<Pick<SessionRow, 'status'>>()
  if (!row) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  return _completionConflict(sessionId)
}

export function _completionConflict(sessionId: string, reason = 'different_payload') {
  return {
    _status: 409, code: 'completion_intent_conflict', reason, sessionId, retryable: false,
    error: 'この棚卸は別の内容で完了済みです',
  }
}

/**
 * 確定済み completion があるかを見て、再送の扱いを決める。
 *
 * @returns 応答オブジェクト（返すべき場合）／ null（新規確定へ進んでよい場合）
 */
export async function _settledCompletion(
  db: D1Database, code: string, sessionId: string, fingerprint: string,
  { type, requireHistory }: { type: 'stock' | 'order', requireHistory: boolean },
) {
  const claim = await db.prepare(`
    SELECT fingerprint, type, taken_at, item_count, total_value
    FROM session_completions WHERE shop_code = ? AND session_id = ?
  `).bind(code, sessionId).first<Pick<SessionCompletionRow, 'fingerprint' | 'type' | 'taken_at' | 'item_count' | 'total_value'>>()

  if (!claim) {
    // claim が無いのに completed = **0016 適用前に完了したセッション**。
    // 当時の要求と同一かを判定する材料が無いため、推測で fingerprint を作らず
    // fail-closed にする（保存済みデータは無傷。詳細APIで内容を確認できる）。
    const row = await db.prepare('SELECT status FROM sessions WHERE id = ? AND shop_code = ?')
      .bind(sessionId, code).first<Pick<SessionRow, 'status'>>()
    if (row?.status === 'completed') return _completionConflict(sessionId, 'already_completed')
    return null
  }

  if (claim.fingerprint !== fingerprint) return _completionConflict(sessionId)

  if (type === 'order') {
    return {
      ok: true, sessionId, type: 'order', itemCount: claim.item_count,
      snapshotSaved: false, replay: true,
    }
  }

  // stale claim を「保存済み」と答えない（DATA-002 再レビュー §5）。
  // session が消えている / snapshot が消えている場合、replay を成功にすると
  // client は存在しない記録を保存済みとして扱う。
  const stamp = requireHistory
    ? readStampResult(await historyStampStatement(db, code, { sessionId }).all())
    : null
  if (requireHistory && !stamp) {
    console.error('[storeHandler] stale completion claim (history missing):', code, sessionId)
    return {
      _status: 409, code: 'completion_record_missing', sessionId, retryable: false,
      error: 'この棚卸の記録が見つかりません。セッションを削除してからやり直してください',
    }
  }

  return {
    ok: true, sessionId, type: 'stock', date: claim.taken_at,
    itemCount: claim.item_count, totalValue: claim.total_value ?? null,
    snapshotSaved: true, replay: true, ...(stamp ?? {}),
  }
}
