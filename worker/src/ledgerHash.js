// 記録の封の決まった形（REC-001・D-063）。app/src/services/ledgerHash.js と同じ中身にする（テストで突き合わせる）。
//   行        = JSON.stringify([seq, shop_code, at, actor_id, actor_name, target, target_id, action, changes_json])
//   rows_hash = SHA-256(行を '\n' でつないだもの)
//   hash      = SHA-256(`${prev_hash}\n${n}\n${upto_seq}\n${rows_hash}`)
// どれも小文字の16進。

const _utf8 = new TextEncoder()
export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', _utf8.encode(text))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}
export const rowLine = r => JSON.stringify([r.seq, r.shop_code, r.at, r.actor_id ?? null, r.actor_name ?? null, r.target, r.target_id, r.action, r.changes_json])
export const rowsHash = rows => sha256Hex(rows.map(rowLine).join('\n'))
export const sealHash = (prevHash, n, uptoSeq, rh) => sha256Hex(`${prevHash}\n${n}\n${uptoSeq}\n${rh}`)
