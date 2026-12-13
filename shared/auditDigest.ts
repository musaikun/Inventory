// 棚卸の操作ログ（session_audit）の指紋（REC-004）。端末（app）とサーバー（worker）が同じこのファイルを読む。
//   行     = JSON.stringify([id, item, action, delta, totalQty, unit, enteredBy, enteredById, at])
//   digest = SHA-256(id の順に並べた行を '\n' でつないだもの)。小文字の16進
// 完了した棚卸の操作ログをこの指紋にして変更の記録（change_log・action 'seal'）へ足すと、
// 記録の封（ledger_seals）の鎖に入る。あとで操作ログを直接書き換えたり消したりすると指紋が合わなくなる。
import { sha256Hex } from './ledgerHash.js'

type NumLike = number | string | null | undefined
type TextLike = string | null | undefined

/** 操作ログの1件。端末の記録と D1 の行（0017_session_audit.sql を名前で詰め替えたもの）の両方を受けるので、値は行にするときに揃える */
export interface AuditDigestRow {
  id: string | number
  item?: TextLike
  action?: TextLike
  delta?: NumLike
  totalQty?: NumLike
  unit?: TextLike
  enteredBy?: TextLike
  enteredById?: TextLike
  at?: NumLike
}

const _num = (v: NumLike): number | null => (v === null || v === undefined || v === '' ? null : Number(v))
export const auditLine = (r: AuditDigestRow): string => JSON.stringify([
  String(r.id), String(r.item ?? ''), String(r.action ?? ''), _num(r.delta), _num(r.totalQty),
  String(r.unit ?? ''), String(r.enteredBy ?? ''), String(r.enteredById ?? ''), Number(r.at) || 0,
])
export function auditDigest(rows: readonly AuditDigestRow[]): Promise<string> {
  const sorted = [...rows].sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0))
  return sha256Hex(sorted.map(auditLine).join('\n'))
}
