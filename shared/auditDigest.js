// 棚卸の操作ログ（session_audit）の指紋（REC-004）。端末（app）とサーバー（worker）が同じこのファイルを読む。
//   行     = JSON.stringify([id, item, action, delta, totalQty, unit, enteredBy, enteredById, at])
//   digest = SHA-256(id の順に並べた行を '\n' でつないだもの)。小文字の16進
// 完了した棚卸の操作ログをこの指紋にして変更の記録（change_log・action 'seal'）へ足すと、
// 記録の封（ledger_seals）の鎖に入る。あとで操作ログを直接書き換えたり消したりすると指紋が合わなくなる。
import { sha256Hex } from './ledgerHash.js'

const _num = v => (v === null || v === undefined || v === '' ? null : Number(v))
export const auditLine = r => JSON.stringify([
  String(r.id), String(r.item ?? ''), String(r.action ?? ''), _num(r.delta), _num(r.totalQty),
  String(r.unit ?? ''), String(r.enteredBy ?? ''), String(r.enteredById ?? ''), Number(r.at) || 0,
])
export function auditDigest(rows) {
  const sorted = [...rows].sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0))
  return sha256Hex(sorted.map(auditLine).join('\n'))
}
