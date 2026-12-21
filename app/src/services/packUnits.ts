// 包装（ケース・間の単位・1個）の決まりごと（D-050・User決定 2026-12-03）。純粋関数。
// スーパーの「ケース・ボール・バラ」に寄せ、画面では「ケース・袋や箱（品目ごとに名前）・1個」。
// 在庫と記録はいつも1個（在庫の単位）で持ち、入れるときだけ単位を選ぶ。
// - ケース入数 = config.lotSizes[品目]（2以上のときだけケースとして扱う）
// - 間の単位   = config.packs[品目].inner = { name, size }（任意）
// - ＋−の増え方 = config.packs[品目].step（'case'|'inner'|'unit'）。無ければ ＋はケース（無ければ1個）・−は1個

import { isRecord } from '../composables/configShape.js'

export type PackStep = 'case' | 'inner' | 'unit'
export interface Pack {
  unit: string
  caseSize: number
  caseName: string
  inner: { name: string; size: number } | null
  step: PackStep | null
}
export interface UnitChoice { key: PackStep; label: string; size: number }
/** 包装を読む設定（lotSizes・packs・units。中身は外から来るので unknown で読む） */
export interface PackConfig { lotSizes?: unknown; packs?: unknown; units?: unknown }

const _isStep = (v: unknown): v is PackStep => v === 'case' || v === 'inner' || v === 'unit'
const _at = (table: unknown, key: string): unknown => (isRecord(table) ? table[key] : undefined)
const _str = (v: unknown): string => (v ? String(v) : '')

const _n = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0 }
const _r = (n: number): number => Math.round(n * 1000) / 1000

/** 品目の包装 */
export function packOf(item: string, config: PackConfig = {}): Pack {
  const lot = _n(_at(config.lotSizes, item))
  const p = _at(config.packs, item) ?? {}
  const inner = _at(p, 'inner')
  const innerSize = _n(_at(inner, 'size'))
  const step = _at(p, 'step')
  return {
    unit: _str(_at(config.units, item)),
    caseSize: lot > 1 ? lot : 0,
    caseName: _str(_at(p, 'caseName')) || 'ケース',
    inner: innerSize > 0 ? { name: _str(_at(inner, 'name')) || '袋', size: innerSize } : null,
    step: _isStep(step) ? step : null,
  }
}

/** 入れるときに選べる単位（1個・間の単位・ケース）。size は在庫の単位でいくつか */
export function unitChoices(pack: Pack): UnitChoice[] {
  const out: UnitChoice[] = [{ key: 'unit', label: pack.unit || '1つ', size: 1 }]
  if (pack.inner) out.push({ key: 'inner', label: pack.inner.name, size: pack.inner.size })
  if (pack.caseSize) out.push({ key: 'case', label: pack.caseName, size: pack.caseSize })
  return out
}

/** 「2ケース＋2袋＋15個」。ケースも間の単位も無い・1つ分に満たないときは ''。半端（小数）は最後の単位に残す */
export function breakdown(qty: unknown, pack: Pack): string {
  const q = Number(qty)
  if (!Number.isFinite(q) || q <= 0 || (!pack.caseSize && !pack.inner)) return ''
  let rest = q
  const parts: string[] = []
  if (pack.caseSize && rest >= pack.caseSize) { const c = Math.floor(rest / pack.caseSize + 1e-9); parts.push(`${c}${pack.caseName}`); rest = _r(rest - c * pack.caseSize) }
  if (pack.inner && rest >= pack.inner.size) { const c = Math.floor(rest / pack.inner.size + 1e-9); parts.push(`${c}${pack.inner.name}`); rest = _r(rest - c * pack.inner.size) }
  if (!parts.length) return ''
  if (rest > 0) parts.push(`${rest}${pack.unit || ''}`)
  return parts.join('＋')
}

/** 「1ケース ＝ 10袋 ＝ 500個」 */
export function packLabel(pack: Pack): string {
  if (!pack.caseSize) return pack.inner ? `1${pack.inner.name} ＝ ${pack.inner.size}${pack.unit}` : ''
  const mid = pack.inner && pack.caseSize % pack.inner.size === 0 ? ` ＝ ${pack.caseSize / pack.inner.size}${pack.inner.name}` : ''
  return `1${pack.caseName}${mid} ＝ ${pack.caseSize}${pack.unit}`
}
