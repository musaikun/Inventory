// 登録・編集の「必要なら」のボタンと、登録できない理由。種類と、サブタスクの有無で決まる。画面は TaskAddSheet.vue
import { computed } from 'vue'
import { timeWords } from '../../../shared/taskTime.js'
import { extendedTasks, ownFiles, routineEnd, routineOptions, taskOptions, workPeriods } from './taskFeatures.js'
import { staffNames, isAdmin } from './useAuth.js'
import { STEPS_MAX } from '../services/taskFields.js'
import type { DockTile } from './workDock.js'
import type { TaskForm } from './taskFormState'

export type PanelKey = 'time' | 'memo' | 'repeat' | 'from' | 'end' | 'more'
interface Deps { f: TaskForm, today: string, editing: boolean, locked: boolean
  /** 開いたとき、その日の1回きりのチェック表だった（期間は持てない） */
  oneDay: boolean
  /** 繰り返しの終わる日を変えられる（登録・作った人・管理者） */
  endable: boolean
  groupRepeat: () => boolean, repeatLabel: () => string, dayLabel: (day: string) => string }

export function useTaskOptions({ f, today, editing, locked, oneDay, endable, groupRepeat, repeatLabel, dayLabel }: Deps) {
  const k = f.kind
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
  /** 終わる日を持てるか（進行中は「いつまで」の欄・いつかは日付が無いので持たない） */
  function ends(): boolean {
    if (k.value === 'repeat') return routineEnd.value && endable && !f.onlyDate.value && !f.fromDate.value
    if (k.value === 'own' || k.value === 'group') return workPeriods.value
    return k.value === 'event' || (k.value === 'task' && !oneDay && !!f.day.value)
  }
  /** その種類で出すボタンか */
  const shown = (p: PanelKey): boolean => {
    const task = k.value === 'task'
    if (p === 'time') return (task && !!f.day.value) || k.value === 'repeat'
    if (p === 'memo') return single.value || k.value === 'event'
    if (p === 'repeat') return !locked && (k.value === 'own' || (k.value === 'group' && groupRepeat()))
    if (p === 'from') return k.value === 'progress' || (k.value === 'repeat' && (!editing || f.day.value > today))
    return p === 'end' ? ends() : Object.values(more.value).some(Boolean)
  }
  const TILES: readonly [PanelKey, string, string, () => string][] = [
    ['time', '時刻', 'timer', timeText], ['end', '終わる日', 'calendar', () => f.deadline.value && dayLabel(f.deadline.value)],
    ['repeat', '繰り返し', 'repeat', () => (f.repeat.value === 'none' ? '' : repeatLabel())], ['from', '始める日', 'calendar', () => dayLabel(f.day.value)],
    ['memo', 'メモ', 'note', () => (f.note.value.trim() ? 'あり' : '')], ['more', 'その他', 'sliders', moreWords],
  ]
  const tiles = computed(() => TILES.filter(([p]) => shown(p)).map(([p, label, icon, sub]): Omit<DockTile, 'k' | 'run'> & { k: PanelKey } => {
    const words = sub()
    return { k: p, label, icon, sub: words, on: !!words }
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
  const hasWho = computed(() => team.value && ['task', 'repeat', 'progress'].includes(k.value))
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
  return { team, single, meaning, more, tiles, lost, dropLost, hasWho, why }
}
