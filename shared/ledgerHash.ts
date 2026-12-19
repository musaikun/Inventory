// 記録の封の決まった形（REC-001・D-063）。端末（app）とサーバー（worker）が同じこのファイルを読む。
//   行        = JSON.stringify([seq, shop_code, at, actor_id, actor_name, target, target_id, action, changes_json])
//   rows_hash = SHA-256(行を '\n' でつないだもの)
//   hash      = SHA-256(`${prev_hash}\n${n}\n${upto_seq}\n${rows_hash}`)
// どれも小文字の16進。

/** 変更の記録（change_log）の1行。列は D1 の表と同じ（0042_change_log.sql） */
export interface LedgerRow {
  seq: number
  shop_code: string
  at: string
  actor_id?: string | null
  actor_name?: string | null
  target: string
  target_id: string
  action: string
  changes_json: string
}

const _utf8 = new TextEncoder()
export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', _utf8.encode(text))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}
export const rowLine = (r: LedgerRow): string => JSON.stringify([r.seq, r.shop_code, r.at, r.actor_id ?? null, r.actor_name ?? null, r.target, r.target_id, r.action, r.changes_json])
export const rowsHash = (rows: readonly LedgerRow[]): Promise<string> => sha256Hex(rows.map(rowLine).join('\n'))
export const sealHash = (prevHash: string, n: number, uptoSeq: number, rh: string): Promise<string> => sha256Hex(`${prevHash}\n${n}\n${uptoSeq}\n${rh}`)
