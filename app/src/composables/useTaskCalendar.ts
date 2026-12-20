// 業務を追加の月のカレンダー（日付・締め切り）。左右に払っても月が変わる（User決定 2026-11-07）。
// 画面は TaskAddSheet.vue（REF-001 で分けた）
import { ref, computed } from 'vue'
import { useHorizontalSwipe } from './useSwipe.js'
import { localDateKey } from '../utils/localDate.js'
import type { TaskForm } from './taskFormState'

export interface CalCell { key: string; d?: number; on?: boolean; today?: boolean; off?: boolean }

export function useTaskCalendar(f: TaskForm, today: string) {
  const calYm = ref({ y: 0, m: 0 })
  function openCal(id: string): void {
    const base = (id === 'deadline' ? f.deadline.value || f.day.value : f.day.value) || today
    const d = new Date(base + 'T00:00:00')
    calYm.value = { y: d.getFullYear(), m: d.getMonth() }
  }
  function stepCal(n: number): void { const d = new Date(calYm.value.y, calYm.value.m + n, 1); calYm.value = { y: d.getFullYear(), m: d.getMonth() } }
  const calSwipe = useHorizontalSwipe({ onLeft: () => stepCal(1), onRight: () => stepCal(-1), threshold: 40 })
  const calCells = computed(() => {
    const { y, m } = calYm.value
    const first = new Date(y, m, 1).getDay(), last = new Date(y, m + 1, 0).getDate()
    const dl = f.open.value === 'deadline'
    const sel = dl ? f.deadline.value : f.day.value
    const min = dl ? (f.day.value || today) : f.isEventMode.value ? '' : today
    const out: CalCell[] = []
    for (let i = 0; i < first; i++) out.push({ key: `b${i}` })
    for (let d = 1; d <= last; d++) {
      const k = localDateKey(new Date(y, m, d))
      out.push({ key: k, d, on: k === sel, today: k === today, off: k < min || (dl && k === min) })
    }
    return out
  })
  function pickDay(c: CalCell): void {
    if (c.off) return
    if (f.open.value === 'deadline') { f.deadline.value = c.key; f.tbd.value = false }
    else {
      f.day.value = c.key
      if (f.deadline.value && f.deadline.value <= c.key) f.deadline.value = ''
      if (f.repeat.value === 'weekly' && !f.weekdays.value.length) f.weekdays.value = [new Date(c.key + 'T00:00:00').getDay()]
    }
    f.open.value = ''
  }
  return { calYm, openCal, stepCal, calSwipe, calCells, pickDay }
}
