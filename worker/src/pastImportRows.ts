// 過去棚卸の取込（IMPORT-001）の明細の検証・sessionId・snapshot。pastImport.js から移した（REF-001）
import { MAX_INGREDIENT_LEN, MAX_UNIT_LEN, MAX_INVENTORY_QTY, MAX_UNIT_PRICE, MAX_PAYLOAD_BYTES } from './constants.js'
import { parseQty, parseClientId, text, jsonByteLength } from './validate.js'
import { getField } from './unknownField.js'

/** 検証済みの取込の明細1行 */
export interface ImportRow { item: string, qty: number, unit: string | null, price: number | null, value: number | null }
/** 取込の要求が断られたときの応答 */
export interface ImportFail { _status: number, code: string, error: string }

export const _now = (): string => new Date().toISOString()

/** 取込バッチID。client採番だが、形は server 側でも縛る。 */
export function parseBatchId(v: unknown): string | null {
  const id = parseClientId(v)
  return id || null      // null（未指定）も undefined（不正）もここでは弾く
}

export function _tooLarge(body: unknown): boolean {
  return jsonByteLength(body) > MAX_PAYLOAD_BYTES
}

/**
 * (shop_code, importBatchId, date) から決まる sessionId。
 *
 * ランダムUUIDだと、応答を取りこぼした再送や同時に届いた2本が別セッションを作る。
 * 「先に SELECT して無ければ作る」だけでは、SELECT と INSERT の間の競合を塞げない。
 * 決定的に採番すれば、どちらの経路も同じ行の upsert に収束する。
 *
 * 形式は UUID v5 相当（SHA-256 の先頭16バイト + version/variant ビット）。
 * router の `/sessions/([0-9a-f-]{36})/lines` を通す必要があるため、UUIDの形を守る。
 */
export async function importSessionId(shopCode: string, batchId: string, date: string): Promise<string> {
  const seed  = `inventory-import|${shopCode}|${batchId}|${date}`
  const hash  = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed))
  const bytes = new Uint8Array(hash).slice(0, 16)
  // 16 バイトあるので [6]・[8] はある
  bytes[6] = (bytes[6]! & 0x0f) | 0x50      // version 5
  bytes[8] = (bytes[8]! & 0x3f) | 0x80      // RFC 4122 variant
  const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * 取込1日ぶんの明細を検証して行へ落とす。
 * 数量は棚卸と同じ契約（0 は正当、負数・非有限は拒否）。
 */
export function _buildRows(items: readonly unknown[]): { rows: ImportRow[], totalValue: number | null, error?: undefined } | { error: ImportFail } {
  const rows: ImportRow[] = []
  const seen = new Set<string>()
  let total = 0
  let hasPrices = false

  for (const raw of items) {
    if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
      return { error: { _status: 400, code: 'invalid_item', error: '明細の形式が不正です' } }
    }
    const item = text(getField(raw, 'item') ?? getField(raw, 'name'), MAX_INGREDIENT_LEN)
    if (!item) continue
    if (seen.has(item)) continue          // PRIMARY KEY(session_id, item_name) 違反を先に潰す
    seen.add(item)

    const qty = parseQty(getField(raw, 'qty'), { min: 0, max: MAX_INVENTORY_QTY })
    if (qty === null) {
      return { error: { _status: 400, code: 'invalid_qty', error: `数量が不正です: ${item}` } }
    }

    let unitPrice: number | null = null
    const rawPrice = getField(raw, 'unitPrice') ?? getField(raw, 'price')
    if (rawPrice != null && rawPrice !== '') {
      const p = Number(rawPrice)
      if (!Number.isFinite(p) || p < 0 || p > MAX_UNIT_PRICE) {
        return { error: { _status: 400, code: 'invalid_price', error: `単価が不正です: ${item}` } }
      }
      unitPrice = p
    }

    const lineValue = unitPrice != null ? Math.round(qty * unitPrice) : null
    if (lineValue != null) { total += lineValue; hasPrices = true }

    rows.push({
      item, qty,
      unit:  getField(raw, 'unit') == null ? null : text(getField(raw, 'unit'), MAX_UNIT_LEN),
      price: unitPrice,
      value: lineValue,
    })
  }

  return { rows, totalValue: hasPrices ? total : null }
}

/**
 * 表示・分析用スナップショットを **検証済みの行から** 組み立てる。
 *
 * client が送ってきた snapshot は使わない。items を持たない snapshot を保存すると、
 * 一覧・カレンダーには出るのに詳細が空という R-001 と同じ見え方を、取込経路から
 * 新しく作れてしまう。ここで作る形は `buildSnapshotFromLines()`（App 側の復元）と
 * 同じ項目にそろえてある。
 */
export function _canonicalSnapshot(
  { sessionId, date, rows, totalValue, batch, now }:
  { sessionId: string, date: string, rows: readonly ImportRow[], totalValue: number | null, batch: string, now: string },
) {
  return {
    date,
    sessionId,
    savedAt:      `${date}T00:00:00.000Z`,   // 実施日。取り込んだ日時ではない
    importedAt:   now,
    source:       'import',
    importBatchId: batch,
    items: rows.map(r => ({
      item:      r.item,
      qty:       r.qty,
      unit:      r.unit ?? '',
      unitPrice: r.price,
      subtotal:  r.value,
      code:      '',
      flagged:   false,
      category:  null,
      lotSize:   '',
      prevMonth: '',
      tagA:      '',
      tagB:      '',
    })),
    itemCount:    rows.length,
    totalValue,
    entryLog:     [],
    participants: null,
    flaggedItems: [],
    auditLog:     [],
    activeMs:     null,
    axisNames:    ['', ''],
    // 端末に実体が無い記録なので訂正させない（復元スナップショットと同じ扱い）。
    locked:       true,
  }
}
