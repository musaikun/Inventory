/**
 * 品目の変更の記録（change_log の target 'config'）を、ホームのお知らせの1行にまとめる（User 2026-12-31）。
 * - 数えるのは新規・削除と、名前・単位・単価の変更だけ。並べ方・写真・発注点などは数えない。単価は、見られない人にはサーバーが渡さない
 * - 1つの品目は1回だけ数える。名前の変更は「新しい名前を足す＋前の名前を消す」と残るので、同じ ID なら変更1つにする。足してすぐ消したものは数えない
 * - 自分の変更は数えない
 */
import { isRecord } from '../composables/configShape.js'
import { localDateKey } from '../utils/localDate.js'

export interface ItemLogRow { seq: number, at: string, by: string, byId: string, id: string, action: string, changes: Record<string, unknown> }
export interface ItemNews { title: string, sub: string }

const _s = (v: unknown): string => (typeof v === 'string' ? v : '')
/** 届いた1件。形が違えば null */
export function itemLogRow(v: unknown): ItemLogRow | null {
  if (!isRecord(v) || typeof v.seq !== 'number') return null
  return { seq: v.seq, at: _s(v.at), by: _s(v.by), byId: _s(v.byId), id: _s(v.id), action: _s(v.action), changes: isRecord(v.changes) ? v.changes : {} }
}

const _at = (r: ItemLogRow, k: string, i: 0 | 1): unknown => { const x = r.changes[k]; return Array.isArray(x) ? x[i] : undefined }
const _num = (v: unknown): number => (typeof v === 'number' && v > 0 ? v : 0)
const _counts = (r: ItemLogRow): boolean => r.action === 'bulk' || r.action === 'create' || r.action === 'delete'
  || (r.id !== '*' && ('units' in r.changes || 'prices' in r.changes))

function _tally(rows: readonly ItemLogRow[]) {
  let made = 0, edited = 0, gone = 0
  const items = new Map<string, { born: Set<string>, dead: Set<string>, edit: boolean }>()
  for (const r of [...rows].sort((a, b) => a.seq - b.seq)) {
    if (r.action === 'bulk') {   // 多すぎて1行にまとめた記録（取り込みなど）
      const c = _num(_at(r, 'created', 1)), d = _num(_at(r, 'removed', 1))
      made += c; gone += d; edited += Math.max(0, _num(_at(r, 'items', 1)) - c - d)
      continue
    }
    const it = items.get(r.id) ?? { born: new Set<string>(), dead: new Set<string>(), edit: false }
    items.set(r.id, it)
    if (r.action === 'create') it.born.add(_s(_at(r, 'name', 1)))
    else if (r.action === 'delete') { const n = _s(_at(r, 'name', 0)); if (!it.born.delete(n)) it.dead.add(n) }
    else it.edit = true
  }
  for (const it of items.values()) {
    if (it.born.size && !it.dead.size) made++
    else if (!it.born.size && it.dead.size) gone++
    else if (it.born.size || it.edit) edited++
  }
  return { made, edited, gone }
}

/** rows: 前に見たあとの記録。more: 多くて読み切れていない。知らせるものが無ければ null */
export function itemNews(rows: readonly ItemLogRow[], isMe: (id: string) => boolean, today: string, more = false): ItemNews | null {
  const list = rows.filter(r => !isMe(r.byId) && _counts(r))
  const { made, edited, gone } = _tally(list)
  const words = [made && `新規 ${made}`, edited && `変更 ${edited}`, gone && `削除 ${gone}`].filter(Boolean)
  const last = list.reduce<ItemLogRow | null>((a, r) => (!a || r.seq > a.seq ? r : a), null)
  if (!words.length || !last) return null
  const people = new Set(list.map(r => r.byId || r.by)).size
  const d = new Date(last.at), day = localDateKey(d)
  const when = Number.isNaN(d.getTime()) ? '' : `${day === today ? '今日' : `${d.getMonth() + 1}/${d.getDate()}`} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
  return {
    title: `品目の変更：${words.join('・')}${more ? ' 以上' : ''}`,
    sub: [people > 1 ? `${last.by || 'だれか'} ほか${people - 1}人` : last.by, when].filter(Boolean).join(' ・ '),
  }
}
