// ホームの「表示」（絞り込みとタスクの並び順）。何を出すかをまとめて決め、端末に覚える（HomeTop から分けた・UX-001）
import { computed, ref, type ComputedRef, type Ref } from 'vue'
import { ALL, HOME_FILTERS, LATE, MINE, TASKS, countHidden, countLeft, isForMe, keeps, readView, type FilterItem } from '../services/homeFilter.js'
import { TASK_ORDERS, type TodayRow } from '../services/homeToday.js'
import type { HomeRow } from '../services/homeStatus.js'
import { isAssignedToMe, type Task } from './useTasks.js'
import { homeRoutines } from './homeRoutines.js'
import type { PersonalItem } from './usePersonalTasks.js'
import type { GroupItem } from './useGroupTasks.js'
import type { LoadState } from './useHomeLoad.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

interface MineRow { t: PersonalItem, done: boolean, sub: string }
interface Source {
  today: Ref<string>
  now: Ref<string>
  solo: ComputedRef<boolean>
  load: ComputedRef<LoadState>
  tasks: ComputedRef<ReadonlyMap<string, Task>>
  shared: ComputedRef<TodayRow[]>
  mine: ComputedRef<MineRow[]>
  team: ComputedRef<GroupItem[]>
  status: ComputedRef<{ rows: HomeRow[], prog: HomeRow[], past: HomeRow[], events: readonly unknown[] }>
}

const _read = () => { try { return localStorage.getItem(STORAGE_KEYS.homeView) } catch { return null } }

export function useHomeFilter(src: Source) {
  const view = ref(readView(_read(), TASK_ORDERS.length))
  function save(filter: number, order: number) {
    view.value = { day: src.today.value, filter, order }
    try { localStorage.setItem(STORAGE_KEYS.homeView, JSON.stringify(view.value)) } catch { /* 覚えられなくても今は切り替わる */ }
  }
  // 日付が変わったら「すべて」。一人の店では「自分の担当」と担当の並びを出さないので、残っていても使わない
  const filter = computed(() => { const v = view.value; return v.day !== src.today.value || (src.solo.value && v.filter === MINE) ? ALL : v.filter })
  const order = computed(() => { const o = view.value.order; return src.solo.value && (o === 1 || o === 4) ? 0 : o })

  const rowTag = (r: HomeRow, kind: FilterItem['kind']): FilterItem => {
    const t = 'id' in r.ref ? src.tasks.value.get(r.ref.id) : undefined
    return { kind, me: isForMe(t, isAssignedToMe(t)), late: kind === 'past' || r.tag?.k === 'late', done: false }
  }
  const rowOf = computed(() => new Map([...src.status.value.rows, ...(filter.value === LATE ? src.status.value.past : [])].map(r => [r.key, r])))
  const lateKeys = computed(() => new Set(src.status.value.rows.filter(r => r.tag?.k === 'late').map(r => r.key)))
  const tagged = computed(() => {
    const day = src.today.value, s = src.status.value
    return {
      shared: src.shared.value.map(row => { const t = src.tasks.value.get(row.id); return { row, x: { kind: 'task', me: isForMe(t, isAssignedToMe(t)), late: lateKeys.value.has(row.key), done: row.done } satisfies FilterItem } }),
      mine: src.mine.value.map(row => ({ row, x: { kind: 'task', me: true, late: !row.done && row.t.repeat === 'once' && row.t.day < day, done: row.done } satisfies FilterItem })),
      team: src.team.value.map(row => ({ row, x: { kind: 'task', me: !!row.mine, late: row.percent < 100 && row.day < day, done: row.percent === 100 } satisfies FilterItem })),
      prog: s.prog.map(row => ({ row, x: rowTag(row, 'progress') })),
      past: s.past.map(row => ({ row, x: rowTag(row, 'past') })),
      routines: homeRoutines(day, src.now.value).map(row => ({ row, x: { kind: 'routine', me: isForMe(row.s.cl, isAssignedToMe(row.s.cl)), late: row.late, done: row.s.complete || row.s.skipped } satisfies FilterItem })),
    }
  })
  const items = computed((): FilterItem[] => {
    const t = tagged.value
    return [...[...t.shared, ...t.mine, ...t.team, ...t.prog, ...t.past, ...t.routines].map(v => v.x),
      ...src.status.value.events.map((): FilterItem => ({ kind: 'event', me: false, late: false, done: false }))]
  })
  const kept = <T>(list: readonly { row: T, x: FilterItem }[]): T[] => list.filter(v => keeps(filter.value, v.x)).map(v => v.row)
  const shown = computed(() => {
    const t = tagged.value
    // 期限超過は一番上に（時刻順の先頭になる時刻を持たせる。画面には出さない）
    const past = kept(t.past).map((r): TodayRow => ({ key: r.key, id: 'id' in r.ref ? r.ref.id : r.key, src: 'shared', title: r.title, time: '00:00', method: 2, owner: r.who || '誰でも', created: '', done: false, offer: false }))
    return { shared: [...past, ...kept(t.shared)], mine: kept(t.mine), team: kept(t.team), prog: kept(t.prog), routines: kept(t.routines) }
  })
  const label = computed(() => HOME_FILTERS[filter.value] ?? HOME_FILTERS[ALL])
  const counts = computed(() => countLeft(items.value))
  const hidden = computed(() => countHidden(items.value, filter.value))
  const _hasToday = computed(() => { const s = shown.value; return s.shared.length + s.mine.length + s.team.length > 0 })
  const _others = computed(() => shown.value.prog.length + shown.value.routines.length > 0)
  // 「今日のタスク」は、絞り込みで1件も無ければ出さない。取得できなかったことは絞り込んでいても知らせる
  const showToday = computed(() => filter.value === ALL || filter.value === TASKS || _hasToday.value || src.load.value === 'failed' || (src.load.value === 'loading' && !_others.value))
  const none = computed(() => !showToday.value && !_others.value)
  // 白く大きく出す「主役」。ふだんは今日のタスク、絞り込みで無ければ次に上の欄
  const hero = computed(() => (filter.value === ALL || filter.value === TASKS || _hasToday.value ? 'td' : shown.value.prog.length ? 'pg' : shown.value.routines.length ? 'rt' : ''))
  return { filter, order, save, label, counts, hidden, shown, rowOf, showToday, none, hero }
}
