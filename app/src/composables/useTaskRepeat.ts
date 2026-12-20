// 業務を追加の繰り返し（毎日・毎週の曜日・毎月の日）と定期の時刻。画面は TaskAddSheet.vue（REF-001 で分けた）
import { computed } from 'vue'
import { CL_TIMES_MAX } from './useChecklists.js'
import type { TaskForm } from './taskFormState'

export const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const mdNum = (x: string) => (x === 'L' ? 99 : Number(x))
const mdSort = (a: string[]) => [...new Set(a)].sort((x, y) => mdNum(x) - mdNum(y))

export function useTaskRepeat(f: TaskForm, today: string) {
  function setRepeat(r: string): void {
    const was = f.repeat.value
    if (was === 'none' && r !== 'none') { f.times.value = f.time.value ? [f.time.value] : []; f.endTime.value = '' }
    if (was !== 'none' && r === 'none') { f.time.value = f.times.value[0] || ''; f.endTime.value = '' }
    f.repeat.value = r
    if (r !== 'none') { f.deadline.value = ''; f.tbd.value = false }
    const d = new Date((f.day.value || today) + 'T00:00:00')
    if (r === 'weekly' && !f.weekdays.value.length) f.weekdays.value = [d.getDay()]
    if (r === 'monthly' && !f.monthDays.value.length) f.monthDays.value = [String(d.getDate())]
  }
  function toggleWeekday(w: number): void {
    f.weekdays.value = f.weekdays.value.includes(w) ? f.weekdays.value.filter(x => x !== w) : [...f.weekdays.value, w].sort()
  }
  function toggleMonthDay(v: string): void {
    f.monthDays.value = f.monthDays.value.includes(v) ? f.monthDays.value.filter(x => x !== v) : mdSort([...f.monthDays.value, v])
  }
  const repeatDays = computed(() => (f.repeat.value === 'weekly' ? f.weekdays.value.join(',') : f.repeat.value === 'monthly' ? f.monthDays.value.join(',') : null))
  const repeatOk = computed(() => f.repeat.value === 'daily' || (f.repeat.value === 'weekly' && f.weekdays.value.length > 0) || (f.repeat.value === 'monthly' && f.monthDays.value.length > 0))
  const repeatLabel = computed(() => {
    if (f.repeat.value === 'daily') return '毎日'
    if (f.repeat.value === 'weekly') return f.weekdays.value.length ? `毎週 ${f.weekdays.value.map(d => WEEK[d]).join('・')}` : '毎週'
    if (f.repeat.value === 'monthly') return f.monthDays.value.length ? `毎月 ${f.monthDays.value.map(d => (d === 'L' ? '月末' : `${d}日`)).join('・')}` : '毎月'
    return 'しない'
  })
  // 定期の時刻: 選ぶたびに足す（✕で外す）
  function addTime(v: string): void {
    if (!/^\d{2}:\d{2}$/.test(v) || f.times.value.includes(v) || f.times.value.length >= CL_TIMES_MAX) { f.time.value = ''; return }
    f.times.value = [...f.times.value, v].sort(); f.time.value = ''
  }
  function removeTime(v: string): void { f.times.value = f.times.value.filter(x => x !== v) }
  return { setRepeat, toggleWeekday, toggleMonthDay, repeatDays, repeatOk, repeatLabel, addTime, removeTime }
}
