import {monthLabel} from '../../../shared/monthRules.js'
// 業務の登録・編集の繰り返し（毎日・毎週の曜日・毎月の日）。画面は TaskAddSheet.vue
import { computed } from 'vue'
import type { TaskForm } from './taskFormState'

export const WEEK = ['日', '月', '火', '水', '木', '金', '土']
export function useTaskRepeat(f: TaskForm, today: string) {
  function setRepeat(r: string): void {
    f.repeat.value = r
    if (r === 'weekly' && !f.weekdays.value.length) f.weekdays.value = [new Date((f.day.value || today) + 'T00:00:00').getDay()]
    if (r === 'monthly' && !f.monthDays.value.length) f.monthDays.value = [String(new Date((f.day.value || today) + 'T00:00:00').getDate())]
  }
  function toggleWeekday(w: number): void {
    f.weekdays.value = f.weekdays.value.includes(w) ? f.weekdays.value.filter(x => x !== w) : [...f.weekdays.value, w].sort()
  }
  const repeatDays = computed(() => (f.repeat.value === 'weekly' ? f.weekdays.value.join(',') : f.repeat.value === 'monthly' ? f.monthDays.value.join(',') : null))
  const repeatLabel = computed(() => {
    if (f.repeat.value === 'daily') return '毎日'
    if (f.repeat.value === 'weekly') return f.weekdays.value.length ? `毎週 ${f.weekdays.value.map(d => WEEK[d]).join('・')}` : '毎週'
    if (f.repeat.value === 'monthly') return f.monthDays.value.length ? `毎月 ${f.monthDays.value.map(monthLabel).join('・')}` : '毎月'
    return 'しない'
  })
  /** 自分のみ・複数人へ送る形（once・daily・weekly:曜日・monthly:日） */
  const ruleText = computed(() => (f.repeat.value === 'none' ? 'once' : f.repeat.value === 'daily' ? 'daily' : `${f.repeat.value}:${repeatDays.value}`))
  return { ruleText, setRepeat, toggleWeekday, repeatDays, repeatLabel }
}
