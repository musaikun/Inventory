/**
 * 完了した棚卸の「レポート」。**ホストにだけ見せる**（金額を含むため）。
 *
 * 品目一覧を1行ずつ追うのではなく、**その棚卸が信用できるかを先に判断する**ための面。
 * だから件数と金額だけでなく、「金額に入っていない品目が何件あるか」「何品目を
 * 複数人が触ったか」を必ず出す。合計金額だけを大きく出すと、実際には単価未設定で
 * 半分しか計上されていない数字を、正しい在庫金額だと誤読させる。
 *
 * 入力はスナップショット（`useHistory.buildSnapshot` の出力）だけ。副作用は持たない。
 */

import { participantStats, sharedItemCounts } from './participantStats.js'
import { isRecord } from '../composables/configShape.js'

type Rec = Record<string, unknown>
const recOf = (v: unknown): Rec | null => isRecord(v) ? v : null
/** スナップショットの品目のうち、品目名が文字のもの */
type NamedItem = Rec & { item: string }
const namedItems = (snap: unknown): NamedItem[] => {
  const items = recOf(snap)?.items
  return Array.isArray(items) ? items.filter((it): it is NamedItem => isRecord(it) && typeof it.item === 'string' && it.item !== '') : []
}

/** 数量の比較の1行 */
export interface QtyRow { item: string; prev: number; curr: number; unit: unknown; ratio?: number }
export interface QtyList { list: QtyRow[]; more: number; count: number; all: QtyRow[] }
/** 金額の差の大きい品目 */
export interface Mover { item: string; prev: number; curr: number; diff: number }

/** 金額差の大きい品目を何件まで出すか */
export const MOVER_LIMIT = 5
/** 数量の比較で「多すぎ／少なすぎ」とみなす倍率（前回比で2倍以上／半分以下） */
export const QTY_OVER_RATIO = 2
/** 数量比較の一覧を何件まで出すか */
export const QTY_LIST_LIMIT = 10

/**
 * 前回と数量で比べる。金額と違い、単価が無くても出せる。
 *   zeroNow   … 前回は数量を入れたのに、今回は 0（使い切った・入れ忘れ・品切れ）
 *   tooMuch   … 前回の2倍以上（納品の二重記録・桁違い・発注しすぎ）
 *   tooLittle … 前回の半分以下（0 は zeroNow に出す）
 * 単位が変わった品目は数量を比べられないので外す。未入力（null）は「数えていない」なので比べない。
 */
function _qtyCompare(snapshot: unknown, prev: unknown): { zeroNow: QtyList, tooMuch: QtyList, tooLittle: QtyList } {
  const before = new Map<string, NamedItem & { qty: number }>()
  for (const it of namedItems(prev)) if (typeof it.qty === 'number') before.set(it.item, { ...it, qty: it.qty })
  const zeroNow: QtyRow[] = [], tooMuch: QtyRow[] = [], tooLittle: QtyRow[] = []
  for (const it of namedItems(snapshot)) {
    if (typeof it.qty !== 'number') continue
    const p = before.get(it.item)
    if (!p || !(p.qty > 0)) continue
    if (p.unit && it.unit && p.unit !== it.unit) continue
    const row: QtyRow = { item: it.item, prev: p.qty, curr: it.qty, unit: it.unit || p.unit || '' }
    if (it.qty === 0) { zeroNow.push(row); continue }
    const ratio = it.qty / p.qty
    if (ratio >= QTY_OVER_RATIO) tooMuch.push({ ...row, ratio: Math.round(ratio * 10) / 10 })
    else if (ratio <= 1 / QTY_OVER_RATIO) tooLittle.push({ ...row, ratio: Math.round(ratio * 10) / 10 })
  }
  zeroNow.sort((a, b) => b.prev - a.prev || a.item.localeCompare(b.item, 'ja'))
  tooMuch.sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0) || a.item.localeCompare(b.item, 'ja'))
  tooLittle.sort((a, b) => (a.ratio ?? 0) - (b.ratio ?? 0) || a.item.localeCompare(b.item, 'ja'))
  // all = 全件（レポートでは枠の中で送って全部見られる・User 2026-10-01）。list / more は先頭だけ使う所のため
  const cut = (arr: QtyRow[]): QtyList => ({ list: arr.slice(0, QTY_LIST_LIMIT), more: Math.max(0, arr.length - QTY_LIST_LIMIT), count: arr.length, all: arr })
  return { zeroNow: cut(zeroNow), tooMuch: cut(tooMuch), tooLittle: cut(tooLittle) }
}

function _num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function _ms(v: unknown): number | null {
  if (v == null || v === '') return null
  const t = typeof v === 'number' ? v : new Date(String(v)).getTime()
  return Number.isFinite(t) ? t : null
}

/**
 * 所要時間 ＝ **ルームを開いてから終了するまで**の実時間。
 *
 * 以前は activeMs（5分以上の中断を除いた稼働時間）をそのまま「所要時間」として出していた。
 * 中断を引いた値は「何分手を動かしたか」であって、棚卸に何時間かかったかではない。
 * 2時間の棚卸が40分と出るため、次回の段取り（何時から始めれば閉店に間に合うか）に使えない。
 *
 * 開始・終了はセッション行（D1 の sessions）が持つ。終了が無い記録では、端末が
 * 保存した時刻（savedAt ≒ 完了した時刻）で代用する。
 */
function _spanMs(snapIn: unknown): number | null {
  const snapshot = recOf(snapIn)
  // 過去データの取込にはルームが無い（startedAt は実施日の0時、endedAt は取り込んだ時刻）。
  // その差は作業時間ではないので、所要時間として出さない。
  if (snapshot?.source === 'import' || snapshot?.importBatchId) return null
  const start = _ms(snapshot?.startedAt)
  if (start == null) return null
  const end = _ms(snapshot?.endedAt) ?? _ms(snapshot?.savedAt)
  if (end == null || end < start) return null
  return end - start
}

/** 品目 → 小計。金額のある品目だけ入る。 */
function _subtotals(snapshot: unknown): Map<string, number> {
  const m = new Map<string, number>()
  for (const it of namedItems(snapshot)) {
    if (it.subtotal != null) m.set(it.item, Number(it.subtotal))
  }
  return m
}

/**
 * 前回との比較。**両方に金額がある品目だけ**を比べる。
 * 片方が単価未設定の品目を 0 として扱うと、単価を入れ忘れただけで
 * 「在庫が丸ごと消えた」ように見える差分が出る。
 */
function _compare(snapIn: unknown, prevIn: unknown) {
  const snapshot = recOf(snapIn), prev = recOf(prevIn)
  if (!prev) return null

  const curr = _subtotals(snapshot)
  const before = _subtotals(prev)

  const listOf = (s: Rec | null): Rec[] => Array.isArray(s?.items) ? s.items.map(recOf).filter((i): i is Rec => i !== null) : []
  const currItems = new Set(listOf(snapshot).filter(i => i.qty != null).map(i => i.item))
  const prevItems = new Set(listOf(prev).filter(i => i.qty != null).map(i => i.item))

  const movers: Mover[] = []
  for (const [item, now] of curr) {
    const was = before.get(item)
    if (was === undefined) continue
    const diff = now - was
    if (diff !== 0) movers.push({ item, prev: was, curr: now, diff })
  }
  movers.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.item.localeCompare(b.item, 'ja'))

  const currTotal = _num(snapshot?.totalValue)
  const prevTotal = _num(prev?.totalValue)
  const valueDiff = currTotal != null && prevTotal != null ? currTotal - prevTotal : null

  return {
    date: prev?.date ?? null,
    totalValue: prevTotal,
    valueDiff,
    // 前回が 0 円のときは割合を出さない（∞ や 0除算を画面へ出さない）
    valuePct: valueDiff != null && prevTotal ? Math.round((valueDiff / prevTotal) * 1000) / 10 : null,
    itemDiff: currItems.size - prevItems.size,
    addedItems:   [...currItems].filter(i => !prevItems.has(i)).length,
    removedItems: [...prevItems].filter(i => !currItems.has(i)).length,
    movers: movers.slice(0, MOVER_LIMIT),
    moversTruncated: Math.max(0, movers.length - MOVER_LIMIT),
    qty: _qtyCompare(snapshot, prev),
  }
}

/**
 * @param {object} snapshot 対象の棚卸スナップショット
 * @param {object|null} prev 直前に完了した棚卸（無ければ null）
 */
export function buildSessionReport(snapIn: unknown, prev: unknown = null) {
  const snapshot = recOf(snapIn)
  const items: unknown[] = Array.isArray(snapshot?.items) ? snapshot.items : []

  const filled = items.map(recOf).filter((i): i is Rec => i !== null && i.qty != null)
  // 「数量は入っているのに単価が無い」＝ 合計金額に**入っていない**品目。
  // レポートの信頼性はここで決まるので、必ず数えて表に出す。
  const unpriced = filled.filter(i => i.unitPrice == null)

  const people = participantStats(snapshot)
  const shared = sharedItemCounts(snapshot)
  const sharedItems = Object.values(shared).filter(n => n > 1).length

  return {
    date:     snapshot?.date ?? null,
    savedAt:  snapshot?.savedAt ?? null,
    activeMs: _num(snapshot?.activeMs),
    // 画面に出す所要時間。開始時刻を持たない古い記録だけ、従来どおり稼働時間へ落とす
    // （出せる数字が他に無い。null にすると「—」になり、かえって分からなくなる）。
    durationMs: _spanMs(snapshot) ?? _num(snapshot?.activeMs),

    items: {
      total:   items.length,
      filled:  filled.length,
      missing: items.length - filled.length,
      flagged: Array.isArray(snapshot?.flaggedItems) ? snapshot.flaggedItems.length : 0,
    },

    value: {
      total:         _num(snapshot?.totalValue),
      pricedCount:   filled.length - unpriced.length,
      unpricedCount: unpriced.length,
      // 金額が一部しか計上されていない棚卸かどうか。画面の注意書きの出し分けに使う。
      partial:       unpriced.length > 0,
    },

    people: {
      count:       people.length,
      sharedItems,                                   // 複数人が触った品目数
      approximate: people.some(p => p.approximate),  // 操作ログが無く品目単位でしか数えられていない
      list: people.map(p => ({
        name: p.name, count: p.count, itemCount: p.itemCount,
        sharedCount: p.sharedCount, totalValue: p.totalValue,
      })),
    },

    prev: _compare(snapshot, prev),
  }
}

/**
 * 履歴一覧から「この棚卸の直前に完了したもの」を選ぶ。
 * 同じセッションは除く。日付が同じでも保存時刻で前後を決める（同日2回に対応する）。
 */
export function findPrevSnapshot<T>(snapshot: unknown, all: readonly T[] = []): T | null {
  // 取込の savedAt は「取り込んだ時刻」。実施日で並べないと、6月分を取り込んだ直後の
  // 9月の棚卸が、前回として6月と比べられてしまう。
  const ts = (sIn: unknown): number | null => {
    const s = recOf(sIn)
    const imported = s?.source === 'import' || !!s?.importBatchId
    const raw = imported && s?.date ? new Date(`${String(s.date)}T12:00:00`).getTime()
              : s?.savedAt ? new Date(String(s.savedAt)).getTime()
              : s?.date    ? new Date(`${String(s.date)}T00:00:00`).getTime()
              : NaN
    return Number.isFinite(raw) ? raw : null
  }
  const base = ts(snapshot)
  if (base == null) return null

  const sid = recOf(snapshot)?.sessionId
  let best: T | null = null, bestTs = -Infinity
  for (const s of all) {
    if (!s || s === snapshot) continue
    const other = recOf(s)?.sessionId
    if (other && sid && other === sid) continue
    const t = ts(s)
    if (t == null || t >= base) continue
    if (t > bestTs) { best = s; bestTs = t }
  }
  return best
}
