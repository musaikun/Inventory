// 取り込みの規格（「50入×10袋」など）からケース入数と間の単位を読む（D-050④・User決定 2026-12-03）。純粋関数。
// 読めたものは候補として出し、人が確かめる（取り込みの確認画面）。確定はしない。
// 読める形（数字は全角も）:
//   50入×10袋 / 50個×10袋 / 50×10 / 50x10 / 50*10 / 10袋×50入 / 500(50×10) / 50入10袋 → 1ケース＝10袋＝500
//   24入 / 24本入 / 入数24 → 1ケース＝24（間の単位なし）
// 「業務用」「1kg」のような、入数でないものは読まない（null）。

const _half = (s: unknown): string => String(s ?? '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
  .replace(/[×ｘＸxX＊*]/g, '×').replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/\s+/g, '')
const INNER_WORDS = ['袋', '箱', 'パック', 'P', 'p', '束', '缶', '本', '枚', '個', '入']
const _innerName = (w: string): string => (['袋', '箱', 'パック', '束', '缶'].includes(w) ? w : w === 'P' || w === 'p' ? 'パック' : '袋')

/** 読めた規格。inner は間の単位（袋など）とその入数 */
export interface PackSpec { caseSize: number, inner: { name: string, size: number } | null }

export function parsePackSpec(text: unknown): PackSpec | null {
  const t = _half(text)
  if (!t) return null
  // 重さ・容量だけ（1kg・500ml）は入数ではない
  if (/^\d+(\.\d+)?(kg|g|ml|l|cc|ℓ)$/i.test(t)) return null
  // 10袋×50入（間の単位が先）
  let m = t.match(/^(\d+)(袋|箱|パック|P|束|缶)×(\d+)(?:入|個|枚|本)?$/)
  if (m) return _pack(Number(m[3]), Number(m[1]), m[2] ?? '')
  // 50入×10袋 / 50個×10袋 / 50×10 / 500(50×10)
  m = t.match(/(\d+)(入|個|枚|本|g|ml)?×(\d+)(袋|箱|パック|P|p|束|缶|入)?/)
  if (m && !['g', 'ml'].includes(m[2] ?? '')) return _pack(Number(m[1]), Number(m[3]), m[4] || '袋')
  // 50入10袋（記号なし）
  m = t.match(/(\d+)入(\d+)(袋|箱|パック|P|束|缶)/)
  if (m) return _pack(Number(m[1]), Number(m[2]), m[3] ?? '')
  // 24入 / 24本入 / 入数24 / 24
  m = t.match(/^(?:入数)?(\d+)(?:個|本|枚|袋|缶)?入?$/)
  if (m && Number(m[1]) > 1) return { caseSize: Number(m[1]), inner: null }
  return null
}

function _pack(size: number, count: number, word: string): PackSpec | null {
  if (!(size > 0) || !(count > 0)) return null
  if (count === 1) return size > 1 ? { caseSize: size, inner: null } : null
  return { caseSize: size * count, inner: { name: _innerName(INNER_WORDS.includes(word) ? word : '袋'), size } }
}
