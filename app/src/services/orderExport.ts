/**
 * 発注の書き出し（User決定 2026-10-07）。文面は送る人に任せ、**品目名と数量だけ**を正しく出す。
 *
 * - 仕入先ごとに分ける（並び替えの1つで分ける。名前に「仕入」「業者」「取引」を含むものを既定に）
 * - 1行 = 「品目名 数量＋単位」（間は全角の空白）。入数が2以上の品目は口数で頼むので「口」を付ける（画面の表示と同じ）
 * - 商品コードは選べば行の先頭に付ける
 */
import { effectiveLot } from './lot.js'
import { isRecord } from '../composables/configShape.js'

export interface ExportGroup { name: string; lines: string[]; text: string }
/** 書き出しに使う設定（品目ごとの表は外から来るので unknown で読む） */
export interface ExportConfig {
  order?: readonly unknown[] | null
  tagsA?: unknown; tagsB?: unknown; codes?: unknown
  axisGroupsA?: readonly unknown[] | null; axisGroupsB?: readonly unknown[] | null
}

const _at = (table: unknown, key: string): unknown => (isRecord(table) ? table[key] : undefined)

const SUPPLIER_RE = /仕入|業者|取引/

/** 既定の分け方。仕入先らしい並び替えがあればそれ、無ければ分けない */
export function defaultExportAxis(axisNames: readonly (string | null | undefined)[] = ['', '']): number {
  for (const i of [0, 1]) if (SUPPLIER_RE.test(axisNames[i] || '')) return i
  return -1
}

function _fmtQty(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)
}

export function exportLine(line: { item?: unknown; qty?: unknown; unit?: unknown; lot?: unknown }, { code = '' }: { code?: unknown } = {}): string {
  const unit = effectiveLot(line.lot) > 1 ? '口' : (line.unit || '')
  return `${code ? `${code} ` : ''}${line.item}\u3000${_fmtQty(Number(line.qty))}${unit}`
}

const OTHER = '分けていない'
/** 分ける並べ方（0/1）の札とグループの順。-1 は分けない */
function _axisOf(config: ExportConfig | null | undefined, axis: number): { tags: unknown, groupOrder: readonly unknown[] } {
  if (axis === 0) return { tags: config?.tagsA, groupOrder: config?.axisGroupsA ?? [] }
  if (axis === 1) return { tags: config?.tagsB, groupOrder: config?.axisGroupsB ?? [] }
  return { tags: null, groupOrder: [] }
}
/** 品目のグループ（札の1つ目。無ければ「分けていない」。分けないなら ''） */
function _groupOf(tags: unknown, name: string): string {
  if (!tags) return ''
  const own = _at(tags, name)
  return String((Array.isArray(own) ? own[0] : undefined) || OTHER)
}

/**
 * order は発注の記録（lines: [{item, qty, unit, lot}]）、config は品目リスト（tagsA/tagsB・axisGroupsA/B・codes・order）。
 * axis = 0/1 で分ける、-1 で分けない
 */
export function buildOrderExport(
  order: { lines?: readonly unknown[] | null } | null | undefined,
  config: ExportConfig | null | undefined,
  { axis = -1, withCode = false }: { axis?: number; withCode?: boolean } = {},
): ExportGroup[] {
  const lines = (order?.lines ?? []).filter(isRecord).filter(l => l.item && Number(l.qty) > 0 && !l.excluded)
  // 品目リストの並び（取込順）で出す。業者の伝票と同じ順になりやすい
  const pos = new Map<unknown, number>((config?.order ?? []).map((n, i) => [n, i]))
  lines.sort((a, b) => (pos.get(a.item) ?? 1e9) - (pos.get(b.item) ?? 1e9))
  const { tags, groupOrder } = _axisOf(config, axis)
  const groups = new Map<string, string[]>()
  for (const l of lines) {
    const name = String(l.item)
    const g = _groupOf(tags, name)
    let ls = groups.get(g)
    if (!ls) { ls = []; groups.set(g, ls) }
    ls.push(exportLine(l, { code: withCode ? (_at(config?.codes, name) || '') : '' }))
  }
  const rank = (g: string): number => (g === OTHER ? 1e9 : groupOrder.includes(g) ? groupOrder.indexOf(g) : 1e8)
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, 'ja'))
    .map(([name, ls]) => ({ name, lines: ls, text: ls.join('\n') }))
}
