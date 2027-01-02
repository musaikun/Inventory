// 登録・編集の設定のボタン（どの種類も同じ6つを同じ場所に。使えないものは押せない枠で残す）と、登録できない理由。画面は TaskAddSheet.vue
import { computed } from 'vue'
import { timeWords } from '../../../shared/taskTime.js'
import { extendedTasks, groupDetails, ownDetails, ownFiles, routineEnd, routineOptions, taskOptions, workPeriods } from './taskFeatures.js'
import { staffNames, isAdmin } from './useAuth.js'
import { STEPS_MAX } from '../services/taskFields.js'
import type { DockTile } from './workDock.js'
import type { TaskForm } from './taskFormState'

export type PanelKey = 'day' | 'time' | 'who' | 'list' | 'memo' | 'more'
/** 「日付」の中で選ぶもの（日付か始める日・終わる日かいつまで・繰り返し・変える範囲） */
export type SlotKey = 'day' | 'end' | 'rule' | 'scope'
export interface Slot { k: SlotKey, label: string, value: string, off?: boolean }
interface Deps { f: TaskForm, today: string, editing: boolean, locked: boolean
  /** 開いたとき、その日の1回きりのチェック表だった（期間は持てない） */
  oneDay: boolean
  /** 登録の画面で、繰り返しと担当から種類が決まる（自分のみの一覧・予定に関係する業務・編集では決まったまま） */
  free: boolean
  /** 繰り返しの終わる日を変えられる（登録・作った人・管理者） */
  endable: boolean
  /** サブタスクをこの画面で直せるか（登録したタスクは詳細で直す） */
  steps: boolean
  /** 繰り返しを直すとき、変える範囲を選べるか */
  scope: boolean
  groupRepeat: () => boolean, repeatLabel: () => string, dayLabel: (day: string) => string, whoName: () => string }

/** 「日付」の中で選ぶもの。選んだ中身では増減させない（使えないときは押せない枠で残す） */
function useSlots({ f, today, editing, locked, oneDay, free, endable, scope, groupRepeat, repeatLabel, dayLabel }: Deps) {
  const k = f.kind
  const _day = (label: string): Slot => ({ k: 'day', label, value: f.day.value ? dayLabel(f.day.value) : '未定' })
  const _end = (off = false, label = '終わる日', none = 'なし'): Slot => ({ k: 'end', label, value: f.deadline.value ? dayLabel(f.deadline.value) : none, off })
  const _rule = (off = false): Slot => ({ k: 'rule', label: '繰り返し', value: repeatLabel(), off })
  const _range = () => (f.onlyDate.value ? `${dayLabel(f.onlyDate.value)}だけ` : f.fromDate.value ? `${dayLabel(f.fromDate.value)}から` : 'これから全部')
  function _repeatSlots(): Slot[] {
    return [...(!editing || f.day.value > today ? [_day('始める日')] : []), ...(!editing || (routineEnd.value && endable) ? [_end(!routineEnd.value || !!f.onlyDate.value || !!f.fromDate.value)] : []), _rule(),
      ...(scope ? [{ k: 'scope', label: '変える範囲', value: _range() } as const] : [])]
  }
  const slots = computed((): Slot[] => {
    if (k.value === 'repeat') return _repeatSlots()
    if (k.value === 'progress') return [_end(false, 'いつまで', '未定'), _day('始める日')]
    if (k.value === 'event') return [_day('日付'), _end()]
    if (k.value === 'task') return [_day('日付'), ...(oneDay ? [] : [_end(!f.day.value)]), ...(free ? [_rule()] : [])]
    const rule = !locked && (k.value === 'own' || groupRepeat())
    return [...(locked ? [] : [_day(k.value === 'group' && !workPeriods.value ? 'いつまで' : f.repeat.value === 'none' ? '日付' : '始める日')]), ...(workPeriods.value || free ? [_end(!workPeriods.value)] : []), ...(rule || free ? [_rule(!rule)] : [])]
  })
  function dayText(): string {
    if (f.repeat.value !== 'none') return repeatLabel()
    if (k.value === 'progress') return f.deadline.value && `${dayLabel(f.deadline.value)}まで`
    return f.day.value && dayLabel(f.day.value) + (f.deadline.value ? `〜${dayLabel(f.deadline.value)}` : '')
  }
  return { slots, dayText }
}

export function useTaskOptions(d: Deps) {
  const { f, editing, oneDay, free, steps, whoName } = d, k = f.kind
  const team = computed(() => staffNames.value.some(p => !p.owner))
  /** 業務1件として保存する（完了の通知・「から」・見せる人・メモを持てる） */
  const single = computed(() => (k.value === 'task' && !oneDay) || k.value === 'progress')
  const own = computed(() => (k.value === 'own' && ownDetails.value) || (k.value === 'group' && groupDetails.value))   // 自分のみ・複数人の時刻・メモ・サブタスク
  const meaning = computed(() => single.value && taskOptions.value)
  // 見せる人・完了の通知は、直すときは詳細の「設定」で変える
  const more = computed(() => ({
    files: !editing && k.value !== 'event' && (ownFiles.value || (single.value && extendedTasks.value)),
    notify: !editing && single.value && taskOptions.value && team.value,
    admins: !editing && single.value && isAdmin.value && team.value,
    carry: k.value === 'repeat' && routineOptions.value,
  }))
  const moreWords = () => [
    more.value.files && f.files.value.length && `添付${f.files.value.length}件`, more.value.notify && f.notifyDone.value && '通知',
    more.value.admins && f.adminsOnly.value && '管理者だけ', more.value.carry && f.carryOver.value && '持ち越す',
  ].filter(Boolean).join('・')
  const timeText = () => (k.value === 'repeat' ? f.times.value.join('・') : timeWords(f.time.value, f.endTime.value, meaning.value ? f.timeMode.value : null) ?? '')
  const hasWho = computed(() => team.value && ['task', 'repeat', 'progress', ...(free ? ['own', 'group'] : [])].includes(k.value))

  const { slots, dayText } = useSlots(d)

  // ── 下の帯の6つ ──
  const whoText = () => (k.value === 'own' ? '自分のみ' : k.value === 'group' ? `${f.ids.value.length}人` : { anyone: '誰でも', none: '未定', all: '全員', '': '' }[f.who.value] ?? whoName())
  const usable = (p: PanelKey): boolean => {
    const task = k.value === 'task'
    if (p === 'day') return slots.value.length > 0
    if (p === 'time') return (task && !!f.day.value) || k.value === 'repeat' || k.value === 'event' || own.value
    if (p === 'who') return hasWho.value
    if (p === 'list') return k.value === 'repeat' || own.value || (steps && (task || k.value === 'progress'))
    return p === 'memo' ? single.value || own.value || k.value === 'event' : Object.values(more.value).some(Boolean)
  }
  const TILES: readonly [PanelKey, () => string, string, () => string][] = [
    ['day', () => (k.value === 'progress' ? 'いつまで' : '日付'), 'calendar', dayText], ['time', () => '時刻', 'timer', timeText],
    ['who', () => '担当', 'users', whoText],
    ['list', () => 'サブタスク', 'list-checks', () => (f.items.value.length ? `${f.items.value.length}個` : '')],
    ['memo', () => 'メモ', 'note', () => (f.note.value.trim() ? 'あり' : '')], ['more', () => 'その他', 'sliders', moreWords],
  ]
  const tiles = computed(() => TILES.map(([p, label, icon, text]): Omit<DockTile, 'k' | 'run'> & { k: PanelKey, off: boolean } => {
    const off = !usable(p), sub = off ? '' : text()
    return { k: p, label: label(), icon, sub, on: !!sub, off }
  }))

  const badEnd = computed(() => ((k.value === 'task' && !oneDay) || k.value === 'event' || own.value) && !!f.time.value && !!f.endTime.value && f.endTime.value <= f.time.value)
  function _whoWhy(): string {
    if (k.value === 'group') return f.ids.value.length > 100 ? '選べるのは100人までです' : ''
    if (!hasWho.value || k.value === 'own') return ''
    return f.who.value ? '' : '担当する人を選んでください'
  }
  /** 登録できない理由（無ければ ''） */
  const why = computed(() => {
    if (f.repeat.value === 'weekly' && !f.weekdays.value.length) return '曜日を選んでください'
    if (f.repeat.value === 'monthly' && !f.monthDays.value.length) return '日を選んでください'
    if (badEnd.value) return `終わりの時刻は${f.time.value}より後にしてください`
    if (((single.value && !editing) || own.value) && f.items.value.length > STEPS_MAX) return `この業務のサブタスクは${STEPS_MAX}個までです`
    return _whoWhy()
  })
  return { meaning, own, more, slots, tiles, why }
}
