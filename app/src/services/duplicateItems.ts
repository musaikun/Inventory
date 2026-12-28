// 同じ品目らしい組（重複の候補）を見つける（ITEM-001 I-5）。
// 強い順に: 商品コードが同じ（code）→ 名前をそろえると同じで単位も同じ（name）→ 片方の名前がもう片方に含まれる（like）。
// 名前のそろえ方は音声入力と同じ（utils/itemMatcher の normalize: 字形・大小・空白・カタカナ/ひらがな）。
// 「別の品目」と答えた組（notDuplicates）と、非表示の品目は出さない。純関数。
import { normalize } from '../utils/itemMatcher.js'

const RANK = { code: 0, name: 1, like: 2 }
export type DuplicateWhy = keyof typeof RANK
export interface DuplicatePair { a: string, b: string, why: DuplicateWhy, code?: string }
export interface DuplicateInput {
  order?: readonly unknown[], units?: Record<string, unknown>, codes?: Record<string, unknown>,
  hidden?: readonly string[], notDuplicates?: readonly string[], idOf: (name: string) => string,
}

/**
 * @param {object} p
 * @param {string[]} p.order 品目名
 * @param {object} [p.units] 品目 → 単位
 * @param {object} [p.codes] 品目 → 商品コード
 * @param {string[]} [p.hidden] 非表示の品目
 * @param {string[]} [p.notDuplicates] 'idA|idB'（小さい方が先）
 * @param {(name:string) => string} p.idOf 品目名 → ID
 * @returns {{ a: string, b: string, why: 'code'|'name'|'like', code?: string }[]}
 */
interface DupKey { n: string, k: string, u: string, c: string }
/** 同じコード・同じ名前（単位が合う）・片方の名前を含む（2文字以上・単位が合う）。どれでもなければ null */
function _whyDuplicate(x: DupKey, y: DupKey): DuplicateWhy | null {
  const unitOk = !x.u || !y.u || x.u === y.u
  if (x.c && x.c === y.c) return 'code'
  if (x.k === y.k && unitOk) return 'name'
  if (unitOk && Math.min(x.k.length, y.k.length) >= 2 && (x.k.includes(y.k) || y.k.includes(x.k))) return 'like'
  return null
}

export function findDuplicatePairs({ order = [], units = {}, codes = {}, hidden = [], notDuplicates = [], idOf }: DuplicateInput): DuplicatePair[] {
  const skip = new Set(notDuplicates)
  const hide = new Set(hidden)
  const items = order.filter((n): n is string => typeof n === 'string' && n !== '' && !hide.has(n))
    .map(n => ({ n, k: normalize(n), u: String(units[n] ?? '').trim(), c: String(codes[n] ?? '').trim() }))
  const out: DuplicatePair[] = []
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const x = items[i], y = items[j]
      if (!x || !y) continue   // 範囲の中なので無いことはない（型のため）
      const why = _whyDuplicate(x, y)
      if (!why) continue
      const key = [idOf(x.n), idOf(y.n)].sort().join('|')
      if (skip.has(key)) continue
      out.push({ a: x.n, b: y.n, why, ...(why === 'code' ? { code: x.c } : {}) })
    }
  }
  return out.sort((p, q) => RANK[p.why] - RANK[q.why])
}
