/**
 * ホームの「表示」の絞り込み（UX-001・User 2026-12-26）。
 * どの行を出すかと、出していない残りの数だけを決める。画面の状態に依らない純粋な関数
 */
import { isRecord } from '../composables/configShape.js'

export const HOME_FILTERS = ['すべて', '自分の担当', '遅れ・期限超過', 'タスクだけ', 'ルーティンだけ', '進行中だけ'] as const
export const ALL = 0, MINE = 1, LATE = 2, TASKS = 3, ROUTINES = 4, PROGRESS = 5

/** 絞り込みで見る1件。past = 期限超過（ふだんは上の「期限超過」にだけ出す）、event = 本日の予定 */
export interface FilterItem {
  kind: 'task' | 'routine' | 'progress' | 'past' | 'event'
  me: boolean      // 自分の担当（「誰でも」も入れる・User 2026-12-26）
  late: boolean
  done: boolean
}

/** 自分が動く業務か。「誰でも」「全員」は入れ、ほかの人の担当（引き受け済みも）と担当未定は入れない */
export function isForMe(t: unknown, assignedToMe: boolean): boolean {
  const assign = isRecord(t) ? t.assign : undefined
  return assign === 'person' ? assignedToMe : assign !== 'none'
}

export function keeps(filter: number, x: Omit<FilterItem, 'done'>): boolean {
  if (filter === LATE) return x.late && x.kind !== 'event'
  if (x.kind === 'past') return false
  if (filter === MINE) return x.me && x.kind !== 'event'
  if (filter === TASKS) return x.kind === 'task'
  if (filter === ROUTINES) return x.kind === 'routine'
  return filter === PROGRESS ? x.kind === 'progress' : true
}

/** 絞り込みごとの、まだ済んでいない数 */
export const countLeft = (items: readonly FilterItem[]): number[] =>
  HOME_FILTERS.map((_, f) => items.filter(x => !x.done && keeps(f, x)).length)

/** 絞り込んで隠れている、まだ済んでいない数（期限超過は上にいつも出ているので数えない） */
export const countHidden = (items: readonly FilterItem[], filter: number): number =>
  items.filter(x => !x.done && keeps(ALL, x) && !keeps(filter, x)).length

export interface HomeView { day: string, filter: number, order: number }
/** 端末に覚えた「表示」。並び順は残し、絞り込みは同じ日のうちだけ（翌日は「すべて」）。壊れた値は初めの形に */
export function readView(raw: string | null, orders: number): HomeView {
  const start: HomeView = { day: '', filter: ALL, order: 0 }
  if (!raw) return start
  try {
    const v: unknown = JSON.parse(raw)
    if (!isRecord(v)) return start
    const pick = (x: unknown, max: number) => (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < max ? x : 0)
    return {
      day: typeof v.day === 'string' ? v.day : '',
      filter: pick(v.filter, HOME_FILTERS.length), order: pick(v.order, orders),
    }
  } catch { return start }
}
