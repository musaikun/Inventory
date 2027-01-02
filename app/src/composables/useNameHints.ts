// 業務名の「明日」「毎週月曜」「15時から」を、日付・繰り返し・時刻に入れる（UX-001）。
// 新しく書いているときは押さなくても入れ、名前からは欄を離れたときに消す。違っていれば「元に戻す」（User 2027-01-02。それまでは候補を押すまで何もしなかった）。
// 日付を自分で決めたあと・カレンダーの日から足すとき・お気に入りや下書きからは、決めた中身を変えないよう候補だけを出す
import { computed, ref, watch } from 'vue'
import { dateWordLabel, findDateWord, type DateWord } from '../services/dateWords.js'
import { findTimeWord, timeWordLabel, type TimeWord } from '../services/timeWord.js'
import { setKind, type TaskForm } from './taskFormState'

interface Deps { f: TaskForm, today: string, setRepeat: (r: string) => void, meaning: () => boolean, canRepeat: () => boolean, /** 自分のみ・複数人でも時刻を入れられる */ canTime: () => boolean, /** 押さなくても入れてよいか */ auto: boolean }
interface Got { text: string, name: string, rest: string, back: () => void, after: string, other?: { text: string, use: () => void } }

/** 自動で入れる欄（元に戻す・人が変えたかを見る） */
const _keys = ['kind', 'day', 'deadline', 'repeat', 'weekdays', 'times', 'time', 'endTime', 'timeMode', 'who'] as const
const _now = (f: TaskForm): string => JSON.stringify(_keys.map(k => f[k].value))
function _snap(f: TaskForm): () => void {
  const kind = f.kind.value, weekdays = [...f.weekdays.value], times = [...f.times.value]
  const texts = (['day', 'deadline', 'repeat', 'time', 'endTime', 'timeMode', 'who'] as const).map(k => [f[k], f[k].value] as const)
  return () => { f.kind.value = kind; f.weekdays.value = weekdays; f.times.value = times; for (const [to, v] of texts) to.value = v }
}

export function useNameHints({ f, today, setRepeat, meaning, canRepeat, canTime, auto }: Deps) {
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
    if (f.time.value || f.times.value.length || !(event || k === 'repeat' || (k === 'task' && f.day.value) || canTime())) return []
    return findTimeWord(f.name.value).filter(w => event || !w.from || meaning())
  }
  function useTime(w: TimeWord): void {
    f.name.value = w.rest
    if (f.kind.value === 'repeat') { f.times.value = [w.time]; return }
    if (meaning()) f.timeMode.value = w.from ? 'from' : 'by'
    f.time.value = w.time
    f.endTime.value = w.end
  }
  const _short = (label: string): string => label.replace(/にする$/, '')
  let busy = false   // 入れている途中（名前を一度書き換えるので、下の watch を止める）
  const on = ref(auto), got = ref<Got | null>(null)
  /** 名前の言葉を、日付 → 時刻の順に入れる。名前は打っている途中なので、まだ変えない */
  function _take(): void {
    const name = f.name.value, back = _snap(f), texts: string[] = []
    busy = true
    const w = findDateWord(name, today)
    if (w && usable(w)) { texts.push(_short(dateWordLabel(w, today))); useDate(w) }
    const [first, second] = times()   // 午前か午後か分からなければ、先の方を入れて、もう一方を出す
    if (first) { texts.push(_short(timeWordLabel(first, meaning()))); useTime(first) }
    const rest = f.name.value
    f.name.value = name
    busy = false
    if (!texts.length) return
    got.value = { text: texts.join('・'), name, rest, back, after: _now(f), ...(second ? { other: { text: `${second.time.replace(/^0/, '')}に`, use: () => _swap(second) } } : {}) }
  }
  function _swap(w: TimeWord): void {
    const g = got.value
    if (!g) return
    if (f.kind.value === 'repeat') f.times.value = [w.time]; else { f.time.value = w.time; f.endTime.value = w.end }
    got.value = { ...g, text: [...g.text.split('・').slice(0, -1), _short(timeWordLabel(w, meaning()))].join('・'), after: _now(f), other: undefined }
  }
  /** 入れた中身を人が変えたら、もう触らない */
  const _touched = (): boolean => !!got.value && got.value.after !== _now(f)
  watch(f.name, name => {
    const g = got.value
    if (busy || !on.value || name === g?.name || (g?.name === '' && name === g.rest)) return
    // 名前から言葉を消したあと（settle）・人が変えたあとは、決まったものとして残す
    if (_touched() || (g && g.name === '')) { on.value = false; got.value = null; return }
    g?.back()
    got.value = null
    _take()
  }, { flush: 'sync' })
  watch(() => _now(f), () => { if (_touched()) { on.value = false; got.value = null } })
  /** 名前を書き終えた（欄を離れた・登録する）: 入れた言葉を名前から消す。言葉しか無ければ残す */
  function settle(): void {
    const g = got.value
    if (!g?.rest || f.name.value !== g.name) return
    got.value = { ...g, name: '', back: () => { f.name.value = g.name; g.back() } }
    f.name.value = g.rest
  }
  function undo(): void { const g = got.value; on.value = false; got.value = null; g?.back() }
  const hints = computed(() => {
    if (on.value) return []
    const w = findDateWord(f.name.value, today)
    return [
      ...(w && usable(w) ? [{ text: dateWordLabel(w, today), use: () => useDate(w) }] : []),
      ...times().map(t => ({ text: timeWordLabel(t, meaning()), use: () => useTime(t) })),
    ]
  })
  return { hints, got, settle, undo }
}
