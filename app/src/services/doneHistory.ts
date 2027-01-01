/**
 * 済んだ業務の履歴（User 2026-11-18）。「済んだものをざっくり全体で見たい。期間・ジャンル・属性で絞れるとよい」。
 * 対象は日付のあるやること・いつか・進行中。イベント（済みが無い）・消したもの・アプリが作ったもの（参加申請など）・対応不要で終えたものは入れない。
 * 定期のチェック表は別の記録（RoutineRecords）にある。
 */
import { localDateKey } from '../utils/localDate.js'
import { isRecord } from '../composables/configShape.js'

/** 業務の1件のうち、履歴で読むところ（中身は外から来るので確かめてから使う） */
export interface DoneTask {
  id?: unknown; text?: unknown; note?: unknown; date?: unknown; dueTime?: unknown; endTime?: unknown; timeMode?: unknown; deadline?: unknown
  progress?: unknown; category?: unknown; kind?: unknown; doneAt?: unknown; closedAt?: unknown; deletedAt?: unknown
  assign?: unknown; doneBy?: unknown; doneList?: unknown; updatedAt?: unknown
}
export type DoneKind = 'task' | 'progress' | 'someday' | 'group'
export interface DoneFilter { days?: number; kind?: string; category?: string; who?: string; late?: string; q?: string; now?: number }

const _date = (v: unknown): Date => new Date(typeof v === 'number' || v instanceof Date ? v : String(v))

export const KIND_LABEL: Record<DoneKind, string> = { task: 'タスク', progress: '進行中', someday: '日付なし', group: '全員完了' }
export const CATEGORY_LABEL: Record<string, string> = { prep: '仕込み', clean: '清掃', order: '発注・納品' }
export const PERIODS = [
  { days: 7, label: '1週間' }, { days: 30, label: '1か月' }, { days: 90, label: '3か月' }, { days: 365, label: '1年' },
]

export const kindOf = (t: DoneTask): DoneKind => (t.kind === 'group' ? 'group' : t.progress ? 'progress' : t.date === '' ? 'someday' : 'task')

const _utc = (k: unknown): number => {
  const [y = NaN, m = NaN, d = 1] = String(k).split('-').map(Number)   // 日が無ければ1日（Date.UTC と同じ）
  return Date.UTC(y, m - 1, d)
}
const _diff = (a: unknown, b: unknown): number => Math.round((_utc(b) - _utc(a)) / 86400_000)

/**
 * 期限に対してどうだったか。null = 期限の無いもの（いつか・締め切り未定の進行中）
 * 終わる日（deadline）があればその日、無ければその日（と時刻）が期限。進行中は終わる日だけ
 */
export function lateness(t: DoneTask | null | undefined): { late: boolean; days: number } | null {
  if (!t?.doneAt) return null
  const doneDay = localDateKey(_date(t.doneAt))
  if (t.progress && !t.deadline) return null
  if (t.deadline) {
    const d = _diff(t.deadline, doneDay)
    return { late: d > 0, days: Math.max(0, d) }
  }
  if (!t.date) return null
  const due = new Date(`${t.date}T${(t.timeMode === 'from' ? t.endTime : t.dueTime) || '23:59'}:59`)
  if (_date(t.doneAt) <= due) return { late: false, days: 0 }
  return { late: true, days: Math.max(0, _diff(t.date, doneDay)) }
}

/** 履歴に入れる済んだもの（済んだ時刻の新しい順） */
export function doneItems<T extends DoneTask>(list: readonly (T | null | undefined)[] | null | undefined): T[] {
  return (list ?? [])
    .filter((t): t is T => !!t && !!t.doneAt && !t.closedAt && !t.deletedAt && t.category !== 'event' && !t.kind)
    .sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)))
}

/**
 * 絞り込み。f = { days, kind, category, who, late, q, now }
 *   kind: '' | 'task' | 'progress' | 'someday' ／ category: '' | 'prep' | 'clean' | 'order' | 'none'
 *   who: '' | 済ませた人の名前 ／ late: '' | 'ok' | 'late' ／ q: 名前・メモの文字
 */
export function filterDone<T extends DoneTask>(items: readonly T[], f: DoneFilter = {}): T[] {
  const now = f.now ?? Date.now()
  const from = f.days ? now - f.days * 86400_000 : -Infinity
  const q = (f.q || '').trim().toLowerCase()
  return items.filter(t => {
    if (_date(t.doneAt).getTime() < from) return false
    if (f.kind && kindOf(t) !== f.kind) return false
    if (f.category && (f.category === 'none' ? !!t.category : t.category !== f.category)) return false
    if (f.who && whoDid(t) !== f.who) return false
    if (f.late) {
      const l = lateness(t)
      if (f.late === 'late' ? !l?.late : !!l?.late) return false
    }
    if (q && !`${String(t.text)} ${String(t.note || '')}`.toLowerCase().includes(q)) return false
    return true
  })
}

/** 済ませた人（「全員」は印を付けた人を並べる） */
export function whoDid(t: DoneTask): string {
  if (t.assign === 'all') return (Array.isArray(t.doneList) ? t.doneList : []).map(x => (isRecord(x) ? x.name : undefined)).filter(Boolean).join('・')
  return t.doneBy ? String(t.doneBy) : ''
}

/** 済ませた日ごとにまとめる [{ day, items }]（新しい日から） */
export function groupByDay<T extends DoneTask>(items: readonly T[]): { day: string; items: T[] }[] {
  const out: { day: string; items: T[] }[] = []
  for (const t of items) {
    const day = localDateKey(_date(t.doneAt))
    const last = out[out.length - 1]
    if (last?.day === day) last.items.push(t); else out.push({ day, items: [t] })
  }
  return out
}

/** 数のまとめ { total, late, byKind } */
export function summarize(items: readonly DoneTask[]): { total: number; late: number; byKind: Record<DoneKind, number> } {
  const byKind: Record<DoneKind, number> = { task: 0, progress: 0, someday: 0, group: 0 }
  let late = 0
  for (const t of items) { byKind[kindOf(t)]++; if (lateness(t)?.late) late++ }
  return { total: items.length, late, byKind }
}

/** 一覧と取り寄せた分をまとめる（同じ1件は updatedAt の新しい方） */
export function mergeById<T extends DoneTask>(a: readonly T[] | null | undefined, b: readonly T[] | null | undefined): T[] {
  const m = new Map<unknown, T>()
  for (const t of [...(a ?? []), ...(b ?? [])]) {
    if (!t?.id) continue
    const cur = m.get(t.id)
    if (!cur || String(t.updatedAt || '') > String(cur.updatedAt || '')) m.set(t.id, t)
  }
  return [...m.values()]
}
