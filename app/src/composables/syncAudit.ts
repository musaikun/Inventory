// ルームの変更履歴（監査ログ）を端末に持つ（REF-001 で useSync から移した）。
// 行はルーム・下書きから来るので中身は確かめない。id と時刻だけを見る。
import { reactive } from 'vue'

export type AuditEntry = Record<string, unknown>
const _isEntry = (v: unknown): v is AuditEntry => typeof v === 'object' && v !== null

export const auditLog: AuditEntry[] = reactive<AuditEntry[]>([])

// 変更履歴の保持上限。参加者別の重複カウントと品目ごとの履歴の正本なので、
// 品目数を大きく上回る件数（1品目を複数人が直す）を持てる必要がある。
// メモリ上の配列なので実用上は上限に当たらないが、暴走時の歯止めとして残す。
// worker 側の MAX_AUDIT_LOG と揃えること。
export const MAX_AUDIT_ENTRIES = 5000

export function capAuditLog(): void {
  if (auditLog.length > MAX_AUDIT_ENTRIES) auditLog.splice(0, auditLog.length - MAX_AUDIT_ENTRIES)
}

export function addLocalAuditEntry(entry: unknown): void {
  if (!_isEntry(entry) || !entry.id || auditLog.some(e => e.id === entry.id)) return
  auditLog.push(entry)
  capAuditLog()
}

export function clearAuditLog(): void {
  auditLog.splice(0, auditLog.length)
}

/**
 * 監査ログ（変更履歴）を取り込む。**置き換えではなく統合する。**
 *
 * ルームに入る前にソロで記録した分は `local-` id で端末にしかなく、DO 側の
 * auditLog には入っていない。init を splice で丸ごと置き換えると、
 * 途中でルームを作る／入り直すたびに、そこまでの変更履歴が消える。
 * 下書きから復元した分も同じ理由でここを通す。
 *
 * id で重複を除き、時刻順に並べ直してから上限で切る。
 */
export function mergeAuditLog(incoming: unknown = []): void {
  if (!Array.isArray(incoming) || incoming.length === 0) return
  const seen = new Set(auditLog.map(e => e.id))
  for (const entry of incoming) {
    if (!_isEntry(entry) || !entry.id || seen.has(entry.id)) continue
    seen.add(entry.id)
    auditLog.push(entry)
  }
  auditLog.sort((a, b) => Number(a?.timestamp ?? 0) - Number(b?.timestamp ?? 0))
  capAuditLog()
}
