// 完了した棚卸の記録（snapshot）を、検証済みの明細から server が組み立て直す（canonical 化・DATA-002 §1）。
// storeHandler.js から移した（REF-001）。完了（storeHandler.js）が使う。
// 端末の snapshot は形を確かめた物（object）として受け、項目は getField で読む（物の上では JS の . と同じ）
import {
  MAX_INGREDIENT_LEN, MAX_UNIT_LEN, MAX_SUPPLIER_LEN, MAX_INVENTORY_QTY, MAX_UNIT_PRICE, MAX_ID_LEN, MAX_DEVICE_NAME_LEN,
  MAX_DEVICE_ID_LEN, MAX_SNAPSHOT_ITEMS, MAX_SNAPSHOT_LOG_ENTRIES, MAX_SNAPSHOT_PARTICIPANTS, MAX_SNAPSHOT_LABELS, MAX_ENTRY_AT_MS,
} from './constants.js'
import { parseOptionalNumber, text } from './validate.js'
import { getField } from './unknownField.js'
import type { InventoryLineRow } from './inventoryLines.js'

/** 保存しないときの応答 */
interface CanonicalError { _status: 400 | 413, code: string, error: string, item?: string }
/** 配列ならその配列、そうでなければ既定の値（要素は unknown） */
const _array = (v: unknown, dflt: unknown[]): unknown[] => (Array.isArray(v) ? v : dflt)

/**
 * client の snapshot から、保存してよい任意 metadata だけを取り出す。
 *
 * 主要項目（items / itemCount / totalValue / date / sessionId / type）はここでは扱わない。
 * それらは検証済みの inventory rows から server が組み立てる。
 * ここに無い鍵（`dirty` / `synced` / `serverRevision` など client 内部の状態や、
 * 未知の任意データ）は捨てる。件数と文字列長も上限で切る。
 */
// 監査エントリの時刻。epoch ms（数値）を第一に扱い、ISO 文字列も受ける。
function _auditTimestamp(v: unknown): number | string {
  const n = parseOptionalNumber(v, { min: 0, max: MAX_ENTRY_AT_MS })
  if (typeof n === 'number') return n
  return text(v, 40)
}

function _snapshotMeta(snapshot: object) {
  const s = (k: string): unknown => getField(snapshot, k)
  const log = (entries: unknown) => _array(entries, [])
    .slice(0, MAX_SNAPSHOT_LOG_ENTRIES)
    .filter((e): e is object => e != null && typeof e === 'object' && !Array.isArray(e))
    .map(e => ({
      id:         text(getField(e, 'id'), MAX_ID_LEN),
      ingredient: text(getField(e, 'ingredient'), MAX_INGREDIENT_LEN),
      action:     text(getField(e, 'action'), 32),
      delta:      parseOptionalNumber(getField(e, 'delta'), { min: -MAX_INVENTORY_QTY, max: MAX_INVENTORY_QTY }) ?? null,
      totalQty:   parseOptionalNumber(getField(e, 'totalQty'), { min: -MAX_INVENTORY_QTY, max: MAX_INVENTORY_QTY }) ?? null,
      unit:       text(getField(e, 'unit'), MAX_UNIT_LEN),
      enteredBy:  text(getField(e, 'enteredBy'), MAX_DEVICE_NAME_LEN),
      // 誰が入れたかの識別子。同名端末の区別と、将来ログを D1 の行として持つときの
      // 集計キーになるので落とさない。
      enteredById: text(getField(e, 'enteredById'), MAX_DEVICE_ID_LEN),
      // client は epoch ms（数値）で送る。text() に通すと "1700000000000" という
      // 文字列になり、`new Date(...)` が Invalid Date になって時刻が表示できなくなる。
      // 数値として解釈できるものは数値で保存し、ISO 文字列だけ文字列で残す。
      timestamp:  _auditTimestamp(getField(e, 'timestamp')),
    }))

  const rawParticipants = s('participants')
  const participants = Array.isArray(rawParticipants)
    ? _array(rawParticipants, [])
        .slice(0, MAX_SNAPSHOT_PARTICIPANTS)
        .filter((p): p is object => p != null && typeof p === 'object' && !Array.isArray(p))
        .map(p => ({
          name:  text(getField(p, 'name'), MAX_DEVICE_NAME_LEN),
          items: _array(getField(p, 'items'), [])
            .slice(0, MAX_SNAPSHOT_ITEMS)
            .filter((it): it is object => it != null && typeof it === 'object')
            .map(it => ({
              item: text(getField(it, 'item'), MAX_INGREDIENT_LEN),
              qty:  parseOptionalNumber(getField(it, 'qty'), { min: -MAX_INVENTORY_QTY, max: MAX_INVENTORY_QTY }) ?? null,
              unit: text(getField(it, 'unit'), MAX_UNIT_LEN),
              // at = その品目を最後に入力した時刻（epoch ms）。参加者別の「いつ」に使う。
              // 端末時計なので順序の根拠にはしない（表示のみ）。範囲外・非数は null に落とす。
              at:   parseOptionalNumber(getField(it, 'at'), { min: 0, max: MAX_ENTRY_AT_MS }) ?? null,
            })),
          totalValue: parseOptionalNumber(getField(p, 'totalValue'), { min: -MAX_UNIT_PRICE * MAX_INVENTORY_QTY, max: MAX_UNIT_PRICE * MAX_INVENTORY_QTY }) ?? null,
        }))
    : null

  return {
    entryLog:     log(s('entryLog')),
    auditLog:     log(s('auditLog')),
    participants,
    flaggedItems: _array(s('flaggedItems'), [])
      .slice(0, MAX_SNAPSHOT_ITEMS)
      .map(v => text(v, MAX_INGREDIENT_LEN))
      .filter(Boolean),
    activeMs:  parseOptionalNumber(s('activeMs'), { min: 0, max: 366 * 86400_000 }) ?? null,
    axisNames: _array(s('axisNames'), ['', ''])
      .slice(0, 2).map(v => text(v, MAX_SUPPLIER_LEN)),
    // 表示の並び（ホームと同じ順で見せるため）。ジャンルの順と、振り分けのグループ順。
    categoryOrder: _labelList(s('categoryOrder'), MAX_INGREDIENT_LEN),
    axisGroupsA:   _labelList(s('axisGroupsA'), MAX_SUPPLIER_LEN),
    axisGroupsB:   _labelList(s('axisGroupsB'), MAX_SUPPLIER_LEN),
    locked: s('locked') === true,
  }
}

/** 表示順のラベル一覧（文字列だけ・重複なし・件数上限つき）。 */
function _labelList(v: unknown, maxLen: number): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of _array(v, []).slice(0, MAX_SNAPSHOT_LABELS)) {
    const t = text(raw, maxLen)
    if (!t || seen.has(t)) continue
    seen.add(t)
    out.push(t)
  }
  return out
}

/**
 * 検証済み inventory rows と client snapshot を突き合わせて canonical snapshot を作る。
 *
 * client の snapshot をそのまま保存すると、items が空・件数や合計が実際と違う・
 * 別セッションの sessionId を名乗る履歴を作れてしまう（＝R-001 と同じ「一覧に出るのに
 * 詳細が合わない」状態を、API から新しく作れる）。
 *
 * - 数量・単位・単価・小計は **rows で上書き**する（正規化）。
 * - `qty` を持つ品目の集合が rows と一致しない場合は保存せず 400 で拒否する。
 *   多い＝サーバーに明細が無いものを「入力済み」と主張している。
 *   少ない＝明細にあるものが履歴から欠ける。どちらも表示が実データと食い違う。
 * - 未入力（`qty: null`）の品目は表示のためにそのまま残す（棚卸で数えなかった品目）。
 *
 * 戻り値は { snapshot } か、保存しないときの { error }
 */
export function _canonicalStockSnapshot(
  { sessionId, date, rows, totalValue, snapshot, now }:
  { sessionId: string, date: string, rows: readonly InventoryLineRow[], totalValue: number | null, snapshot: object, now: string },
): { snapshot: Record<string, unknown>, error?: undefined } | { error: CanonicalError, snapshot?: undefined } {
  const rowByItem = new Map(rows.map(r => [r.item, r]))
  const rawItems  = _array(getField(snapshot, 'items'), [])
  if (rawItems.length > MAX_SNAPSHOT_ITEMS) {
    return { error: { _status: 413, code: 'snapshot_too_large', error: 'スナップショットの品目数が多すぎます' } }
  }

  const items: Record<string, unknown>[] = []
  const matched = new Set<string>()
  const seen    = new Set<string>()

  for (const raw of rawItems) {
    if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
      return { error: { _status: 400, code: 'invalid_snapshot', error: 'スナップショットの明細が不正です' } }
    }
    const item = text(getField(raw, 'item'), MAX_INGREDIENT_LEN)
    if (!item || seen.has(item)) continue
    seen.add(item)

    const row = rowByItem.get(item)
    if (!row) {
      // 明細に無い品目が数量を主張している = 改ざんか client 側の不整合。
      if (getField(raw, 'qty') != null) {
        return {
          error: {
            _status: 400, code: 'snapshot_mismatch', item,
            error: '棚卸の明細とスナップショットが一致しません',
          },
        }
      }
      // 未入力の品目はそのまま表示用に残す。
      items.push({
        item, qty: null, unit: text(getField(raw, 'unit'), MAX_UNIT_LEN), unitPrice: null, subtotal: null,
        ..._snapshotItemLabels(raw),
      })
      continue
    }

    matched.add(item)
    items.push({
      item,
      qty:       row.qty,
      unit:      row.unit ?? '',
      unitPrice: row.price,
      subtotal:  row.value,
      ..._snapshotItemLabels(raw),
    })
  }

  if (matched.size !== rows.length) {
    return {
      error: {
        _status: 400, code: 'snapshot_mismatch',
        error: '棚卸の明細とスナップショットが一致しません',
      },
    }
  }

  return {
    snapshot: {
      // ── server が決める主要項目 ──
      sessionId,
      date,
      type:       'stock',
      savedAt:    now,          // 端末時計ではなくサーバー時刻を正とする
      items,
      itemCount:  rows.length,
      totalValue,
      // ── allowlist した任意 metadata ──
      ..._snapshotMeta(snapshot),
    },
  }
}

/** 明細に影響しない表示用ラベル（切り詰めるだけ・保存してよい）。 */
function _snapshotItemLabels(raw: object) {
  const r = (k: string): unknown => getField(raw, k)
  const category = r('category')
  return {
    code:      text(r('code'), MAX_ID_LEN),
    flagged:   r('flagged') === true,
    category:  category == null ? null : text(category, MAX_INGREDIENT_LEN),
    lotSize:   text(r('lotSize'), MAX_UNIT_LEN),
    prevMonth: text(r('prevMonth'), MAX_UNIT_LEN),
    tagA:      text(r('tagA'), MAX_SUPPLIER_LEN),
    tagB:      text(r('tagB'), MAX_SUPPLIER_LEN),
  }
}
