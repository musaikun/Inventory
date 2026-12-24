// AI が送る入庫の行の確かめ（docs/mcp-server.md）。純関数。
// 入庫できるのは店に今ある品目だけ（品目は作らない。無ければ import_items で先に足す）。
// 名前のゆれ（ひらがな・カタカナ・全角半角）は今ある品目名にそろえ、単位は品目の単位にそろえる。
// 合わない行は、直す欄・期待する形・来た値を返す（AI が自分で直して試し直せるように）。
import { MAX_INGREDIENT_LEN, MAX_MOVEMENT_QTY } from './constants.js'
import { isValidDate } from './validate.js'
import { foldName, _obj, _str, _list } from './mcpToolKit.js'

type Obj = Record<string, unknown>
/** 確かめた入庫の1行（movementStore にそのまま渡せる形） */
export interface StockLine {
  item: string
  qty: number
  unit: string
  lotDate: string | null
  lotKind: 'exp' | 'buy' | null
  itemId?: string
}
export interface StockFix {
  field: 'item' | 'qty' | 'unit' | 'lotDate' | 'lotKind'
  expected: string
  got?: unknown
}
export interface StockRow {
  index: number
  item: string
  result: 'ok' | 'invalid'
  qty?: number
  unit?: string
  /** 名前のゆれをそろえた（送られた名前） */
  sentAs?: string
  hidden?: boolean
  reason?: string
  fix?: StockFix
  /** item が見つからないとき: 似た今ある品目 */
  candidates?: string[]
}
export interface StockPlan {
  rows: StockRow[]
  lines: StockLine[]
}

interface Known { name: string, unit: string, caseSize: number | null, hidden: boolean, itemId: string | null }

/** 今の品目（名前のゆれ → 品目の情報） */
function _known(cfg: Obj): Map<string, Known> {
  const hidden = new Set(_list(cfg.hiddenItems).map(_str))
  const units = _obj(cfg.units), lots = _obj(cfg.lotSizes), ids = _obj(cfg.itemIds)
  const out = new Map<string, Known>()
  for (const name of [..._list(cfg.order).map(_str), ...hidden].filter(Boolean)) {
    const lot = Number(lots[name])
    out.set(foldName(name), {
      name, unit: _str(units[name]), hidden: hidden.has(name),
      caseSize: Number.isInteger(lot) && lot > 1 ? lot : null,
      itemId: _str(ids[name]) || null,
    })
  }
  return out
}

function _candidates(fold: string, known: Map<string, Known>): string[] {
  if (!fold) return []
  const hits: string[] = []
  for (const [f, k] of known) if (f.length >= 1 && (f.includes(fold) || fold.includes(f))) hits.push(k.name)
  return hits.slice(0, 5)
}

type Bad = { reason: string, fix: StockFix, candidates?: string[] }
const _bad = (field: StockFix['field'], reason: string, expected: string, got: unknown, extra: Partial<Bad> = {}): Bad =>
  ({ reason, fix: { field, expected, ...(got === undefined ? {} : { got }) }, ...extra })

/** 単位が品目の単位と違うとき: ケース入数が分かれば掛け算を勧める */
function _unitFix(k: Known, unit: string, qty: number): Bad {
  const tip = k.caseSize ? `。1ケース = ${k.caseSize}${k.unit} なので、ケースで数えたなら qty を ${qty * k.caseSize} にして unit を「${k.unit}」にする` : `。別の単位で数えたなら「${k.unit}」に直した数にする`
  return _bad('unit', `「${k.name}」の単位は「${k.unit}」です（送られた単位: ${unit}）`, `「${k.unit}」か省略${tip}`, unit)
}

/** 入庫の数として正しいか（0より大きく上限以下の有限の数） */
const _isQty = (qty: unknown): qty is number => typeof qty === 'number' && Number.isFinite(qty) && qty > 0 && qty <= MAX_MOVEMENT_QTY
/** 入庫の数が正しくないときの Bad（_isQty で外れたものだけを渡す） */
function _qtyBad(qty: unknown, k: Known): Bad {
  const tip = typeof qty === 'string' ? '。文字ではなく数で（「12本」なら 12）' : ''
  return _bad('qty', `「${k.name}」の数が正しくありません`, `0より大きく${MAX_MOVEMENT_QTY}以下の数${tip}`, qty)
}

/** 期限・買った日（任意）。合わなければ Bad */
function _lot(r: Obj, k: Known): { lotDate: string | null, lotKind: 'exp' | 'buy' | null } | Bad {
  if (r.lotDate === undefined || r.lotDate === null || r.lotDate === '') return { lotDate: null, lotKind: null }
  if (!isValidDate(r.lotDate)) return _bad('lotDate', `「${k.name}」の日付が正しくありません`, 'YYYY-MM-DD（例: 2026-12-31）。分からなければ省く', r.lotDate)
  if (r.lotKind !== undefined && r.lotKind !== 'exp' && r.lotKind !== 'buy') return _bad('lotKind', '日付の種類が正しくありません', 'exp（期限）か buy（買った日）', r.lotKind)
  return { lotDate: r.lotDate, lotKind: r.lotKind === 'exp' ? 'exp' : 'buy' }
}

/** 品目名を今ある品目に引く。無ければ似た候補つきの Bad */
function _find(raw: unknown, known: Map<string, Known>): Known | Bad {
  const sent = typeof raw === 'string' ? raw.trim() : ''
  if (!sent || sent.length > MAX_INGREDIENT_LEN) return _bad('item', '品目名がありません', '店に今ある品目名（search_items で確かめる）', raw)
  const k = known.get(foldName(sent))
  if (k) return k
  const candidates = _candidates(foldName(sent), known)
  return _bad('item', `「${sent}」は店の品目にありません`, candidates.length
    ? '候補（candidates）のどれかなら、その名前に直す。どれでもなければ import_items で品目を先に足す'
    : '店に今ある品目名。無い品目なら import_items で先に足してから入庫する', sent, candidates.length ? { candidates } : {})
}

const _isBad = (v: object): v is Bad => 'fix' in v

/** 入庫の1行を確かめる */
export function checkStockLine(raw: unknown, known: Map<string, Known>): StockLine & { k: Known } | Bad {
  const r = _obj(raw)
  const k = _find(r.item, known)
  if (_isBad(k)) return k
  const qty = r.qty
  if (!_isQty(qty)) return _qtyBad(qty, k)
  const unit = typeof r.unit === 'string' ? r.unit.trim() : ''
  if (unit && k.unit && foldName(unit) !== foldName(k.unit)) return _unitFix(k, unit, qty)
  const lot = _lot(r, k)
  if (_isBad(lot)) return lot
  return { item: k.name, qty, unit: k.unit || unit, ...lot, ...(k.itemId ? { itemId: k.itemId } : {}), k }
}

/** 入庫の行を全部確かめる（設定は変えない） */
export function planStock(cfg: Obj, input: unknown[]): StockPlan {
  const known = _known(cfg)
  const rows: StockRow[] = [], lines: StockLine[] = []
  input.forEach((raw, index) => {
    const c = checkStockLine(raw, known)
    if (_isBad(c)) { rows.push({ index, item: _str(_obj(raw).item).slice(0, MAX_INGREDIENT_LEN), result: 'invalid', ...c }); return }
    const { k, ...line } = c
    const sent = _str(_obj(raw).item).trim()
    rows.push({ index, item: line.item, result: 'ok', qty: line.qty, unit: line.unit, ...(sent !== line.item ? { sentAs: sent } : {}), ...(k.hidden ? { hidden: true } : {}) })
    lines.push(line)
  })
  return { rows, lines }
}

async function _hashId(src: string): Promise<string> {
  const buf = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(src)))
  return 'ai-' + [...buf.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** 入庫の中身から決まる ID（同じ入庫を2回送っても1回の記録になる） */
export async function stockMoveId(keyId: string, date: string, note: string, lines: StockLine[]): Promise<string> {
  return _hashId(JSON.stringify([keyId, date, note, lines.map(l => [l.item, l.qty, l.unit, l.lotDate, l.lotKind])]))
}

/**
 * その ID の入庫を人が取り消していたときの、次の ID（取り消した時刻から決まる）。
 * 同じ ID のまま書くと取り消しが外れる（24時間を過ぎると「元に戻せません」で書けない）ので、別の記録にする。
 * 取り消した時刻は変わらないので、同じ中身をまた送っても同じ ID になり、二重にはならない
 */
export async function nextStockMoveId(id: string, deletedAt: string): Promise<string> {
  return _hashId(JSON.stringify([id, deletedAt]))
}
