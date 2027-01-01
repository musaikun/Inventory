// 登録・編集の設定のボタン（どの種類も同じ6つを同じ場所に。使えないものは押せない枠で残す）と、登録できない理由。画面は TaskAddSheet.vue
import { computed } from 'vue'
import { timeWords } from '../../../shared/taskTime.js'
import { extendedTasks, ownFiles, routineEnd, routineOptions, taskOptions, workPeriods } from './taskFeatures.js'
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
  /** 繰り返しの終わる日を変えられる（登録・作った人・管理者） */
  endable: boolean
  /** サブタスクをこの画面で直せるか（登録したタスクは詳細で直す） */
  steps: boolean
  /** 繰り返しを直すとき、変える範囲を選べるか */
  scope: boolean
  groupRepeat: () => boolean, repeatLabel: () => string, dayLabel: (day: string) => string, whoName: () => string }

/** 「日付」の中で選ぶもの。選んだ中身では増減させない（使えないときは押せない枠で残す） */
function useSlots({ f, today, editing, locked, oneDay, endable, scope, groupRepeat, repeatLabel, dayLabel }: Deps) {
  const k = f.kind
  const _day = (label: string): Slot => ({ k: 'day', label, value: f.day.value ? dayLabel(f.day.value) : '未定' })
  const _end = (off = false, label = '終わる日', none = 'なし'): Slot => ({ k: 'end', label, value: f.deadline.value ? dayLabel(f.deadline.value) : none, off })
  const _rule = (): Slot => ({ k: 'rule', label: '繰り返し', value: repeatLabel() })
  const _range = () => (f.onlyDate.value ? `${dayLabel(f.onlyDate.value)}だけ` : f.fromDate.value ? `${dayLabel(f.fromDate.value)}から` : 'これから全部')
  function _repeatSlots(): Slot[] {
    return [_rule(), ...(!editing || f.day.value > today ? [_day('始める日')] : []), ...(routineEnd.value && endable ? [_end(!!f.onlyDate.value || !!f.fromDate.value)] : []),
      ...(scope ? [{ k: 'scope', label: '変える範囲', value: _range() } as const] : [])]
  }
  const slots = computed((): Slot[] => {
    if (k.value === 'repeat') return _repeatSlots()
    if (k.value === 'progress') return [_end(false, 'いつまで', '未定'), _day('始める日')]
    if (k.value === 'event') return [_day('日付'), _end()]
    if (k.value === 'task') return [_day('日付'), ...(oneDay ? [] : [_end(!f.day.value)])]
    const rule = !locked && (k.value === 'own' || groupRepeat())
    return [...(locked ? [] : [_day(k.value === 'group' && !workPeriods.value ? 'いつまで' : f.repeat.value === 'none' ? '日付' : '始める日')]), ...(rule ? [_rule()] : []), ...(workPeriods.value ? [_end()] : [])]
  })
  function dayText(): string {
    if (f.repeat.value !== 'none') return repeatLabel()
    if (k.value === 'progress') return f.deadline.value && `${dayLabel(f.deadline.value)}まで`
    return f.day.value && dayLabel(f.day.value) + (f.deadline.value ? `〜${dayLabel(f.deadline.value)}` : '')
  }
  return { slots, dayText }
}

export function useTaskOptions(d: Deps) {
  const { f, editing, steps, whoName } = d, k = f.kind
  const team = computed(() => staffNames.value.some(p => !p.owner))
  /** 業務1件として保存する（完了の通知・「から」・見せる人・メモを持てる） */
  const single = computed(() => (k.value === 'task' && !f.listDay.value) || k.value === 'progress')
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
  const hasWho = computed(() => team.value && ['task', 'repeat', 'progress'].includes(k.value))

  const { slots, dayText } = useSlots(d)

  // ── 下の帯の6つ ──
  const whoText = () => ({ anyone: '誰でも', none: '未定', all: '全員', '': '' }[f.who.value] ?? whoName())
  const usable = (p: PanelKey): boolean => {
    const task = k.value === 'task'
    if (p === 'day') return slots.value.length > 0
    if (p === 'time') return (task && !!f.day.value) || k.value === 'repeat' || k.value === 'event'
    if (p === 'who') return hasWho.value || k.value === 'group'
    if (p === 'list') return k.value === 'repeat' || (steps && (task || k.value === 'progress'))
    return p === 'memo' ? single.value || k.value === 'event' : Object.values(more.value).some(Boolean)
  }
  const DAY: Partial<Record<typeof k.value, string>> = { repeat: '繰り返し', progress: 'いつまで' }
  const TILES: readonly [PanelKey, () => string, string, () => string][] = [
    ['day', () => DAY[k.value] ?? '日付', 'calendar', dayText], ['time', () => '時刻', 'timer', timeText],
    ['who', () => (k.value === 'group' ? '対象者' : '担当'), 'users', () => (k.value === 'group' ? `${f.ids.value.length}人` : whoText())],
    ['list', () => 'サブタスク', 'list-checks', () => (f.items.value.length ? `${f.items.value.length}個` : '')],
    ['memo', () => 'メモ', 'note', () => (f.note.value.trim() ? 'あり' : '')], ['more', () => 'その他', 'sliders', moreWords],
  ]
  const tiles = computed(() => TILES.map(([p, label, icon, text]): Omit<DockTile, 'k' | 'run'> & { k: PanelKey, off: boolean } => {
    const off = !usable(p), sub = off ? '' : text()
    return { k: p, label: label(), icon, sub, on: !!sub, off }
  }))

  /** サブタスクのある1日だけのタスクには残せないもの。黙って捨てず、外すまで登録させない */
  const lost = computed(() => (!f.listDay.value || editing ? [] : [
    f.note.value.trim() && 'メモ', f.notifyDone.value && '完了の通知', f.adminsOnly.value && '管理者だけ', f.files.value.length && !ownFiles.value && '添付',
    f.time.value && ((taskOptions.value && f.timeMode.value === 'from') || f.endTime.value) && '「から」と終わりの時刻',
  ].filter((x): x is string => !!x)))
  function dropLost(): void {
    f.note.value = f.endTime.value = ''; f.notifyDone.value = f.adminsOnly.value = false; f.timeMode.value = 'by'
    if (!ownFiles.value) f.files.value = []
  }
  const badEnd = computed(() => ((k.value === 'task' && !f.listDay.value) || k.value === 'event') && !!f.time.value && !!f.endTime.value && f.endTime.value <= f.time.value)
  function _whoWhy(): string {
    if (k.value === 'group') return f.ids.value.length < 2 ? '2人以上選んでください' : f.ids.value.length > 100 ? '選べるのは100人までです' : ''
    if (!hasWho.value) return ''
    if (!f.who.value) return '担当する人を選んでください'
    return f.who.value === 'none' && !single.value ? 'サブタスクのある業務の担当は、「誰でも」か人を選んでください' : ''
  }
  /** 登録できない理由（無ければ ''） */
  const why = computed(() => {
    if (f.repeat.value === 'weekly' && !f.weekdays.value.length) return '曜日を選んでください'
    if (f.repeat.value === 'monthly' && !f.monthDays.value.length) return '日を選んでください'
    if (badEnd.value) return `終わりの時刻は${f.time.value}より後にしてください`
    if (single.value && !editing && f.items.value.length > STEPS_MAX) return `この業務のサブタスクは${STEPS_MAX}個までです`
    return _whoWhy() || (lost.value.length ? `サブタスクを付けると、${lost.value.join('・')}は残せません` : '')
  })
  return { meaning, more, slots, tiles, lost, dropLost, why }
}
