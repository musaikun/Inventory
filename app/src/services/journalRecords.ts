// 日誌の「記録」（実行した棚卸・発注・入出庫）を日ごとに組み立てる（User決定 2026-10-09）。
//
// - 棚卸: 始め〜終わり。操作が5分以上なかった区間は「中断」（棚卸の変更の記録の時刻から割り出す。
//   今は実働時間の合計しか保存していないので、区間は記録の時刻の空きで見る。過去の棚卸にも使える）
// - 発注: 同じ発注（sessionId）でまとめる（仕入先ごとに分かれて保存されている）
// - 入出庫: 品目シートで1つずつ入れたもの（isQuickMovement）は、同じ種類で30分以内に続いたものを1件にまとめる。
//   納品の取込・発注からの入庫など、まとめて入れた記録はそのまま
// 画面には依存しない（テストしやすいように、材料は引数で受け取る）
import { isQuickMovement } from './itemDayLog.js'
import { isRecord } from '../composables/configShape'

type Rec = Record<string, unknown>
const _rec = (v: unknown): Rec => (isRecord(v) ? v : {})
const _list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const _str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** 中断（ミリ秒の時刻と長さ） */
export interface Pause { from: number, to: number, ms: number }
export interface WorkSpan { from: number | null, to: number | null, pauses: Pause[], activeMs: number | null }
/** 人ごとの入力の区間 */
export interface CrewSpan { name: string, from: number, to: number, count: number }
export interface RecordLine { item: unknown, qty: number, unit: string }

export const PAUSE_MS = 5 * 60 * 1000
export const MOVE_MERGE_MS = 30 * 60 * 1000

const _ms = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const t = typeof v === 'number' ? v : Date.parse(String(v))
  return Number.isFinite(t) ? t : null
}

/**
 * 作業の区間と中断。stamps は入力の時刻（ミリ秒）。始め・終わりが無ければ stamps の最初・最後。
 * 中断＝隣り合う入力の間が PAUSE_MS 以上空いたところ（始め〜最初の入力、最後の入力〜終わりは数えない）。
 */
export function workSpans(start: unknown, end: unknown, stamps: readonly unknown[] = []): WorkSpan {
  const ts = stamps.map(_ms).filter((t): t is number => t != null).sort((a, b) => a - b)
  const from = _ms(start) ?? ts[0] ?? null
  const to = _ms(end) ?? ts[ts.length - 1] ?? null
  const pauses: Pause[] = []
  for (let i = 1; i < ts.length; i++) {
    const a = ts[i - 1] ?? 0, b = ts[i] ?? 0
    const gap = b - a
    if (gap >= PAUSE_MS) pauses.push({ from: a, to: b, ms: gap })
  }
  const total = from != null && to != null ? Math.max(0, to - from) : null
  const activeMs = total != null ? Math.max(0, total - pauses.reduce((s, p) => s + p.ms, 0)) : null
  return { from, to, pauses, activeMs }
}

/**
 * 人ごとの入力の区間（User決定 2026-11-02）: 名前・最初と最後の入力の時刻・入れた品目の数。
 * 短い棚卸や中断の無い棚卸でも、だれがいつからいつまで数えたかを日誌で見られるように。最初に入れた人から順
 */
export function crewSpans(audit: readonly unknown[] = []): CrewSpan[] {
  const by = new Map<string, { name: string, from: number, to: number, items: Set<unknown> }>()
  for (const x of audit) {
    const e = _rec(x)
    const t = _ms(e.timestamp)
    const name = e.enteredBy ? String(e.enteredBy) : ''
    if (t == null || !name) continue
    let c = by.get(name)
    if (!c) { c = { name, from: t, to: t, items: new Set() }; by.set(name, c) }
    if (t < c.from) c.from = t
    if (t > c.to) c.to = t
    if (e.ingredient) c.items.add(e.ingredient)
  }
  return [...by.values()].sort((a, b) => a.from - b.from).map(c => ({ name: c.name, from: c.from, to: c.to, count: c.items.size }))
}

/** 品目シートで1つずつ入れた入出庫を、同じ種類・30分以内の続きで1件にまとめる */
export function mergeMovements(moves: readonly unknown[] = []) {
  interface Group { moves: Rec[], first: number | null, last: number | null }
  const out: Group[] = []
  const alive = moves.map(_rec).filter(m => !m.deletedAt)
  for (const type of ['in', 'out']) {
    const quick = alive.filter(m => m.type === type && isQuickMovement(m)).sort((a, b) => (_ms(a.savedAt) ?? 0) - (_ms(b.savedAt) ?? 0))
    let cur: Group | null = null
    for (const m of quick) {
      const t = _ms(m.savedAt) ?? 0
      if (cur && t - (cur.last ?? 0) <= MOVE_MERGE_MS) {
        cur.moves.push(m); cur.last = t
      } else {
        cur = { moves: [m], first: t, last: t }
        out.push(cur)
      }
    }
    for (const m of alive.filter(x => x.type === type && !isQuickMovement(x))) {
      // 取込の savedAt は「取り込んだ時刻」。その日の時刻として帯に置くと別の時刻になるので、時刻なしにする
      const t = m.source === 'import' ? null : (_ms(m.savedAt) ?? 0)
      out.push({ moves: [m], first: t, last: t })
    }
  }
  return out.map(g => {
    const m0 = g.moves[0] ?? {}
    const byItem = new Map<unknown, RecordLine>()
    for (const m of g.moves) for (const x of _list(m.lines)) {
      const l = _rec(x)
      const cur = byItem.get(l.item)
      if (cur) cur.qty = Math.round((cur.qty + Number(l.qty)) * 1000) / 1000
      else byItem.set(l.item, { item: l.item, qty: Number(l.qty), unit: l.unit ? String(l.unit) : '' })
    }
    const lines = [...byItem.values()]
    const kind: 'in' | 'out' = m0.type === 'out' ? 'out' : 'in'
    return {
      key: `${kind}-${String(m0.id)}`, kind, at: g.first, end: g.moves.length > 1 ? g.last : null,
      title: `${kind === 'out' ? '出庫' : '入庫'} ${lines.length}品目`,
      by: [...new Set(g.moves.map(m => m.by).filter(Boolean))].join('・'),
      note: m0.note ? String(m0.note) : (m0.source === 'import' ? '取込' : ''),
      lines, count: g.moves.length,
    }
  })
}

/** 発注は同じ発注（sessionId）で1件に。sessionId の無いものはそのまま */
export function mergeOrders(orders: readonly unknown[] = []) {
  const groups = new Map<unknown, Rec[]>()
  for (const x of orders) {
    const o = _rec(x)
    const k = o.sessionId || o.id
    const g = groups.get(k)
    if (g) g.push(o); else groups.set(k, [o])
  }
  return [...groups.values()].map(list => {
    const o0 = list[0] ?? {}
    const at = Math.min(...list.map(o => _ms(o.savedAt) ?? Infinity))
    const lines = list.flatMap(o => _list(o.lines).map(l => ({ ..._rec(l), supplier: o.supplier ? String(o.supplier) : '' })))
    const suppliers = [...new Set(list.map(o => o.supplier).filter(Boolean))]
    return {
      key: `order-${String(o0.sessionId || o0.id)}`, kind: 'order' as const, at: Number.isFinite(at) ? at : null, end: null,
      title: `発注 ${suppliers.length > 1 ? `${suppliers.length}社 ` : ''}${lines.length}品目`,
      by: '', note: suppliers.join('・'), lines, sessionId: o0.sessionId ?? null, orders: list,
    }
  })
}

/**
 * その日の棚卸の記録。sessions は完了した棚卸（日付はカレンダーと同じ決め方で呼び出し側が絞る）。
 * snapshotOf(id) → 端末にある明細（auditLog の時刻・参加者・金額）
 */
export function stockRecords<S extends { id?: unknown }>(sessions: readonly S[] = [], snapshotOf: (id: unknown) => unknown = () => null) {
  return sessions.map(sess => {
    const s: Rec = _rec(sess)
    const raw = snapshotOf(s.id)
    const snap = isRecord(raw) ? raw : null
    const audit = _list(snap?.auditLog)
    const stamps = audit.map(e => _rec(e).timestamp)
    const imported = !!s.importBatchId
    const span: WorkSpan = imported ? { from: null, to: null, pauses: [], activeMs: null } : workSpans(s.startedAt, s.endedAt, stamps)
    const people = _list(snap?.participants).map(x => { const p = _rec(x); return { name: p.name, count: Array.isArray(p.items) ? p.items.length : 0 } })
    const crew = imported ? [] : crewSpans(audit)
    const items = snap ? _list(snap.items).filter(i => _rec(i).qty != null).length : (typeof s.itemCount === 'number' ? s.itemCount : 0)
    return {
      key: `stock-${s.id}`, kind: 'stock', at: span.from, end: span.to, pauses: span.pauses,
      activeMs: typeof snap?.activeMs === 'number' ? snap.activeMs : span.activeMs,
      pauseMs: span.pauses.reduce((n, p) => n + p.ms, 0),
      // 完了を取り消して続けた棚卸は回数を添える（完了→再開の間は入力が空くので中断として出る・2026-11-30）
      title: `棚卸 完了 ・ ${items}品目${s.reopenCount ? ` ・ 再開${String(s.reopenCount)}回` : ''}`, items, imported,
      by: people.map(p => p.name).join('・'), people, crew,
      total: snap?.totalValue ?? null, session: sess,
    }
  })
}

/**
 * 棚卸の時間の一言: 「合計 5時間40分 ・ 中断12回 2時間35分」（User決定 2026-10-25）。
 * 端末1台の操作時間（activeMs）は全員の作業と合わず紛らわしいので出さない。合計＝始め〜終わり
 */
export function stockTimeLabel(rec: unknown): string {
  const r = _rec(rec)
  if (r.imported || typeof r.at !== 'number' || typeof r.end !== 'number') return ''
  const pauses = _list(r.pauses).map(_rec)
  const n = pauses.length
  const pauseMs = typeof r.pauseMs === 'number' ? r.pauseMs : null
  const sum = (): number => pauses.reduce((s: number, p) => s + (Number(p.to) - Number(p.from)), 0)
  // 日をまたいだ棚卸: 合計は夜をまたぐので出さず、日付と作業した時間（中断を除く）にする
  const a = new Date(r.at), e = new Date(r.end)
  if (a.toDateString() !== e.toDateString()) {
    const pause = pauseMs ?? sum()
    return [`${a.getMonth() + 1}/${a.getDate()}〜${e.getMonth() + 1}/${e.getDate()}`, `作業 ${fmtDuration(Math.max(0, r.end - r.at - pause))}`, n ? `中断${n}回` : ''].filter(Boolean).join(' ・ ')
  }
  return [`合計 ${fmtDuration(r.end - r.at)}`, n ? `中断${n}回 ${fmtDuration(pauseMs ?? sum())}` : ''].filter(Boolean).join(' ・ ')
}

/** 1日の記録を時刻の順に（時刻の無いもの＝取込などは最後） */
export function sortRecords<T extends { at?: number | null }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity))
}

export function fmtDuration(ms: number | null | undefined): string {
  if (ms == null) return ''
  const m = Math.round(ms / 60000)
  if (m < 60) return `${m}分`
  return `${Math.floor(m / 60)}時間${m % 60 ? `${m % 60}分` : ''}`
}
export function fmtHm(ms: number | null | undefined): string {
  if (ms == null) return ''
  const d = new Date(ms)
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** 'YYYY-MM-DD…' か ISO の時刻 → 端末の地域の日付 */
function _dayKey(raw: unknown): string {
  const v = String(raw ?? '')
  if (!v) return ''
  if (!v.includes('T')) return v.slice(0, 10)
  const t = new Date(v)
  if (Number.isNaN(t.getTime())) return v.slice(0, 10)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}

/**
 * 棚卸の日（カレンダー・レポートと同じ）。**始めた日**。日をまたいだ棚卸も始めた日の棚卸にする
 * （月末に始めた棚卸をその月に入れる・User決定 2026-11-05。以前は終わった日）。
 * 明細があれば明細の日付（＝完了のときに決めた棚卸日。サーバーの taken_at と同じ）を使う。
 * 取込は終わりが「取り込んだ日時」なので、始め（実施日 'YYYY-MM-DD…'）の日付だけを使う
 */
export function stockDateKey(sess: unknown, snapshot: unknown = null): string {
  const s = _rec(sess), snap = _rec(snapshot)
  const imported = !!s.importBatchId || snap.source === 'import' || !!snap.importBatchId
  if (imported) {
    const d = String(s.startedAt || '').slice(0, 10) || _str(snap.date)
    if (d) return d
  }
  if (snap.date) return String(snap.date)
  return _dayKey(s.startedAt ?? s.endedAt)
}

/** 棚卸の作業が載る日（始めた日〜終えた日）。日をまたいだ棚卸は、日誌ではどちらの日にも出す */
export function stockWorkDays(sess: unknown, snapshot: unknown = null): { from: string, to: string } {
  const s = _rec(sess), snap = _rec(snapshot)
  const from = stockDateKey(sess, snapshot)
  if (s.importBatchId || snap.source === 'import') return { from, to: from }
  const end = _dayKey(s.endedAt)
  return { from, to: end && end > from ? end : from }
}
