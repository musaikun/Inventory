// 業務名の「明日」「毎週月曜」「15時から」から、日付・繰り返し・時刻の候補を出す。押すまで何も変えない（名前の一部のこともある・User 2026-12-26）
import { computed } from 'vue'
import { dateWordLabel, findDateWord, type DateWord } from '../services/dateWords.js'
import { findTimeWord, timeWordLabel, type TimeWord } from '../services/timeWord.js'
import { setKind, type TaskForm } from './taskFormState'

interface Deps { f: TaskForm, today: string, setRepeat: (r: string) => void, meaning: () => boolean, canRepeat: () => boolean }

export function useNameHints({ f, today, setRepeat, meaning, canRepeat }: Deps) {
  /** その日付・繰り返しの言葉を、今の種類で使えるか */
  function usable(w: DateWord): boolean {
    const k = f.kind.value
    if (w.kind === 'day') return ['task', 'event', 'own', 'group'].includes(k) && w.day !== f.day.value
    if (k === 'repeat') return w.kind === 'weekly' && f.repeat.value !== 'weekly'
    return canRepeat() && f.repeat.value === 'none'
  }
  function useDate(w: DateWord): void {
    f.name.value = w.rest
    if (w.kind === 'day') { f.day.value = w.day; return }
    if (w.kind === 'weekly') f.weekdays.value = w.weekdays
    if (f.kind.value === 'task') setKind(f, 'repeat', today)
    setRepeat(w.kind)
  }
  function times(): TimeWord[] {
    const k = f.kind.value, event = k === 'event'
    if (f.time.value || f.times.value.length || !(event || k === 'repeat' || (k === 'task' && f.day.value))) return []
    return findTimeWord(f.name.value).filter(w => event || !w.from || meaning())
  }
  function useTime(w: TimeWord): void {
    f.name.value = w.rest
    if (f.kind.value === 'repeat') { f.times.value = [w.time]; return }
    if (meaning()) f.timeMode.value = w.from ? 'from' : 'by'
    f.time.value = w.time
    f.endTime.value = w.end
  }
  return computed(() => {
    const w = findDateWord(f.name.value, today)
    return [
      ...(w && usable(w) ? [{ text: dateWordLabel(w, today), use: () => useDate(w) }] : []),
      ...times().map(t => ({ text: timeWordLabel(t, meaning()), use: () => useTime(t) })),
    ]
  })
}
