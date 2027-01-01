<script lang="ts">
import { ref } from 'vue'
// 日誌で見ている日（外＝ホームや棚卸の詳細からもこの日を指定して開く）。'' は今日
export const journalDate = ref('')
// 日誌を開いたときは月のカレンダー（User決定 2026-11-05）。外から「この日を開いて」と頼まれたときだけ、その日を開いて始める
let _openOnMount = false, _itemOnMount: unknown = null
/** その日を開く（一覧。予定ボードはやめた・User 2026-11-30） */
export function openJournalDay(d: string) { journalDate.value = d; _openOnMount = true }
/** カレンダー（月）を開く（ホームの「カレンダー ›」から・User 2026-11-30） */
export function openJournalMonth() { journalDate.value = ''; _openOnMount = false }
/** その日を開いて、さらに中身のシートも開く（ホームの「店の今」から・User 2026-11-08）
 *  item: { type: 'task'|'progress', id } | { type: 'list', clId, slot } */
export function openJournalItem(d: string, item: unknown) { openJournalDay(d); _itemOnMount = item }
/** 開くときに1回だけ、外から頼まれた開き方を受け取って消す（次に開くときに持ち越さない） */
function _takeMountRequest(): { open: boolean, item: unknown } {
  const req = { open: _openOnMount, item: _itemOnMount }
  _openOnMount = false
  _itemOnMount = null
  return req
}
/** 開いている業務のカレンダーで、その日を開く（再読み込みで開き直す・nav.js の day 層） */
export const journalDayReq = ref('')
</script>

<script setup lang="ts">
import {useCalendarWork} from '../composables/useCalendarWork.js'
/**
 * 日誌（業務日誌）＝お店のカレンダー（User決定 2026-10-26・モック キャンバス「日誌カレンダー」①）。
 * 何をやったか・これから何をするかを見る（申し送り・連絡は日誌に出さない。ホームの「連絡」へ）。
 * - 開くと月のカレンダーを画面いっぱいに（JournalMonth）。マスは日付・札2つまで・済み具合の帯1本
 * - 日を押すと、そのマスが広がってその日の中身をタイムラインで（DayTimeline・行は services/dayTimeline.js）
 *   丸を押すと済む、行を押すと中身。＋でその日に追加。前後の日へも送れる
 * 以前の「週の帯・担当者で絞る・伝票・申し送りの欄」（2026-10-25）はやめた
 */
import { useLayerWhile } from '../composables/useEscapeKey.js'
import { askConfirm } from '../composables/askConfirm.js'
import LineIcon from './LineIcon.vue'
import { computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { animateScrollLeft } from '../utils/scrollAnim.js'   // ref は上の <script> で読んでいる
import TaskDetailPage from './TaskDetailPage.vue'
import JournalMonth from './JournalMonth.vue'
import DayTimeline from './DayTimeline.vue'
import ProgressSheet from './ProgressSheet.vue'
import RoutineRecords from './RoutineRecords.vue'
import ChecklistRunSheet from './ChecklistRunSheet.vue'
import TaskAddSheet from './TaskAddSheet.vue'
import ChecklistTemplatesPage from './ChecklistTemplatesPage.vue'
import CopyDatesSheet from './CopyDatesSheet.vue'
import { addTemplate, pullTemplates } from '../composables/useTemplates.js'
import { pullChecklists, checklists, checklistsForDay, saveChecklist, newItemId, markChecklistItem, canMarkChecklist, canUnmark } from '../composables/useChecklists.js'
import { isSimple, WHOLE } from '../services/checklistSchedule.js'
import { tasksOn, eventsOn, aliveEvents, overdueTasks, carriedTasks, somedayTasks, addTask, pullTasks, editTask, setTaskAssign, dueProgress, reopenProgress, toggleTask, canToggleTask, canEditTask, aliveTasks, progressTasks, isStale } from '../composables/useTasks.js'
import { can, staffNames, loadStaffNames, getSessions } from '../composables/useAuth.js'
import { useHistory } from '../composables/useHistory.js'
import { useOrders } from '../composables/useOrders.js'
import { useMovements, unreflectedOrders } from '../composables/useMovements.js'
import { useDayNotes } from '../composables/useDayNotes.js'
import { stockRecords, mergeOrders, mergeMovements, sortRecords, stockDateKey, stockWorkDays } from '../services/journalRecords.js'
import { buildDayTimeline, type TlRow, type TlLive } from '../services/dayTimeline.js'
import { isRecord } from '../composables/configShape.js'
import { errorText } from '../utils/errorText.js'
import type { Task } from '../composables/useTasks.js'
import type { Checklist } from '../composables/useChecklists.js'

type Rec = Record<string, unknown>
const _txt = (v: unknown) => (typeof v === 'string' ? v : ''), _opt = (v: unknown) => (isRecord(v) ? v : null)   // 追加の画面へ渡す中身
/** ✓の画面で開いているチェック表の1回 */
interface ClRun { cl: Rec, date: string, slot?: string }
import { localDateKey } from '../utils/localDate.js'

const props = withDefaults(defineProps<{
  // 棚卸・発注の途中（今日のタイムラインに「途中」で出す）
  activeSession?: Rec | null
  activeOrderSession?: Rec | null
  stockCount?: number
  orderCount?: number
}>(), { activeSession: null, activeOrderSession: null, stockCount: 0, orderCount: 0 })
const emit = defineEmits<{ viewSession: [s: unknown], openUpgrade: [], resume: [s: unknown], receiveOrder: [o: Rec | null] }>()

const today = localDateKey()
// 外（ホーム・履歴の画面）からこの日を指定して開く。'' は月だけ
const date = journalDate
const _mountReq = _takeMountRequest()
const open = ref(_mountReq.open && !!date.value)
const _item0 = _mountReq.item
const origin = ref<object | null>(null)
watch(date, v => { if (v) open.value = true })
watch(journalDayReq, d => { if (!d) return; journalDayReq.value = ''; date.value = d; open.value = true }, { immediate: true })
// 一覧が左・カレンダーが右（D-066）。2枚は横につながった1本の帯（横のスクロールで1枚ずつ止まる）。
// 払えばそのまま指についてくる。前後の日（送り）は縦に動く
const dayAnim = ref('none')
const dayKey = computed(() => date.value || today)
const trackEl = ref<HTMLElement | null>(null)
let _stopPane = () => {}
function _goPane(list: boolean, smooth = true) {
  const el = trackEl.value
  if (!el || !el.clientWidth) return
  const left = list ? 0 : el.clientWidth
  if (Math.abs(el.scrollLeft - left) < 2) return
  _stopPane(); _stopPane = animateScrollLeft(el, left, { smooth })   // ほかの画面を開く速さ（0.26 秒）にそろえる（User 2026-12-06）
}
onUnmounted(() => _stopPane())
watch(open, v => nextTick(() => _goPane(v)))
onMounted(() => nextTick(() => _goPane(open.value, false)))
function pick(d: string, o: object) { dayAnim.value = 'none'; origin.value = o; date.value = d; open.value = true }
function closeDay() { open.value = false }
function stepDay(n: number) {
  const d = new Date((date.value || today) + 'T00:00:00'); d.setDate(d.getDate() + n)
  dayAnim.value = n > 0 ? 'next' : 'prev'
  origin.value = null; date.value = localDateKey(d)
}

// ── 材料 ──
const sessions = ref<Rec[]>([])
onMounted(async () => {
  pullTasks(); pullChecklists(); pullTemplates(); loadStaffNames()
  try { const r = await getSessions(); sessions.value = Array.isArray(r) ? r.filter(isRecord) : [] } catch (_) { sessions.value = [] }
})
const { getSnapshotBySessionId } = useHistory()
const { getOrders } = useOrders()
const { getMovements } = useMovements()
// まだ入庫していない発注（直近30日）。業務からも気づけるように出し、押すと品目・在庫の入出庫へ入れる（User 2026-12-03）
const pendingOrders = computed(() => (can('move') && !props.activeSession ? unreflectedOrders(getOrders(), getMovements(), 30) : []))
const firstOrder = computed(() => pendingOrders.value[0] ?? null)
const _md = (d: unknown) => (typeof d === 'string' && d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '')
const { getNote, setNote } = useDayNotes()
const completedStock = computed(() => sessions.value.filter(s => s.status === 'completed' && (s.type ?? 'stock') !== 'order'))
/** その日の記録（棚卸・発注・入出庫）を時刻の順に */
function recordsOn(d: string) {
  // 日をまたいだ棚卸は、始めた日にも終えた日にも出す（その日の分だけ・services/dayTimeline.js）
  const ss = completedStock.value.filter(s => { const w = stockWorkDays(s, getSnapshotBySessionId(s.id)); return w.from <= d && d <= w.to })
  return sortRecords([
    ...stockRecords(ss, getSnapshotBySessionId),
    ...mergeOrders(getOrders().filter(o => o.date === d)),
    ...mergeMovements(getMovements().filter(m => m.date === d)),
  ])
}
const stockDays = computed(() => new Set(completedStock.value.map(s => stockDateKey(s, getSnapshotBySessionId(s.id)))))
const orderDays = computed(() => new Set(getOrders().map(o => o.date)))
const _plain = (d: string) => tasksOn(d).filter(t => !t.progress)
const _noteText = (d: string) => { const n = getNote(d); return isRecord(n) && typeof n.text === 'string' ? n.text : '' }

/** 月のマス: 済み具合の帯と札（棚卸・発注・メモ。先の日は予定を点線） */
// 帯: 過ぎた日は 全部済み／一部／やり残し。今日から先で登録した業務があれば青の「予定あり」（User決定 2026-11-07）。
// 毎日・毎週のルーティンだけでは青にしない（どの日も青くなって見分けられない）。1回きりのやること・チェック表で数える
const {onDay,selectedWork}=useCalendarWork(dayKey)
function dayInfo(d: string) {
  const extras=onDay(d)
  const ts = _plain(d)
  const ls = checklistsForDay(d)
  const total = ts.length + ls.length + extras.length
  const done = extras.filter(x=>x.done).length + ts.filter(t => t.doneAt).length + ls.filter(r => r.complete).length
  // 予定: まだのやること・チェック表。繰り返しも入れる（毎日のものは全部の日が青くなるので入れない・User 2026-11-08）
  const plans = d < today ? [] : [
    ...extras.filter(x=>!x.done&&!x.daily).map(x=>x.title),
    ...ts.filter(t => !t.doneAt).map(t => t.text),
    ...ls.filter(r => !r.complete && r.cl.repeat !== 'daily').map(r => r.cl.name ?? ''),
  ]
  const planned = plans.length
  const st = d < today ? (!total ? '' : done === total ? 'y' : done ? 'p' : 'x')
    : total && done === total ? 'y' : planned ? 'f' : ''
  const fut = d > today
  const tags: { label: string, kind: string, future?: boolean }[] = []
  if (stockDays.value.has(d) || (d === today && props.activeSession)) tags.push({ label: '棚卸', kind: 'stock' })
  // 発注スケジュール（発注日の予定）はカレンダーに出さない（User決定 2026-10-26）。実際にした発注だけ
  if (orderDays.value.has(d) || (d === today && props.activeOrderSession)) tags.push({ label: '発注', kind: 'order' })
  const note = _noteText(d)
  if (note) tags.push({ label: note.slice(0, 8), kind: 'plan', future: fut })
  // 先の予定は名前も出す（カレンダーだけで何があるか分かるように・User 2026-11-08）
  for (const p of plans) tags.push({ label: p.slice(0, 8), kind: 'plan', future: fut })
  return { st, tags }
}

// ── その日の中身 ──
const timeline = computed(() => {
  const d = date.value || today
  const isToday = d === today
  const _live = (kind: TlLive['kind'], session: Rec | null, count: number): TlLive[] => (session ? [{ kind, session, count }] : [])
  const live = isToday ? [..._live('stock', props.activeSession, props.stockCount), ..._live('order', props.activeOrderSession, props.orderCount)] : []
  const base=buildDayTimeline({
    date: d, today, tasks: _plain(d), lists: checklistsForDay(d), records: recordsOn(d), live,
    late: isToday ? overdueTasks(today) : [], carry: isToday ? carriedTasks(today) : [], progress: isToday ? dueProgress(today) : progressOn(d),
    note: _noteText(d), someday: isToday ? somedayTasks.value : [], events: eventsOn(d),
  })
  if(d>today) return base
  return {...base,count:base.count+selectedWork.value.length,done:base.done+selectedWork.value.filter(x=>x.done).length}
})
const picked = ref<{ id: string } | null>(null)     // 詳細の画面で開いているやること・イベント（TaskDetailPage）
// 消す（作った人とオーナー・未完了の間。D-070）
const progOpen = ref<Task | null>(null)
const recOpen = ref<{ focus: Checklist } | null>(null)    // ルーティンの記録
const memoOpen = ref(false), memoText = ref('')
function openMemo() { memoText.value = _noteText(date.value); memoOpen.value = true }
function saveMemo() { const n = getNote(date.value); setNote(date.value, { text: memoText.value, tags: (isRecord(n) && n.tags) || [] }); memoOpen.value = false }
// その日のメモを消す（User決定 2026-11-11）
async function deleteMemo() {
  if (!await askConfirm({ title: 'この日のメモを消しますか？', ok: '消す', danger: true })) return
  setNote(date.value, {}); memoOpen.value = false; say('メモを消しました')
}
const err = ref('')
/** 丸を押したその場で済み・取り消しにできる行か（できない行は → で中身を開く・User 2026-12-25） */
function quick(x: TlRow): boolean {
  if (x.ref.type === 'task') return canToggleTask(x.ref.task)
  if (x.ref.type !== 'list') return false
  const s = x.ref.run, m = s.marks[WHOLE]
  return isSimple(s.cl) && canMarkChecklist(s.cl) && !(m && !canUnmark(m)) && s.date <= today
}
/** 丸: その場で済む・取り消す（できないものは中身を開いて理由を見せる） */
async function check(x: TlRow) {
  err.value = ''
  if (!quick(x)) { openItem(x); return }
  if (x.ref.type === 'task') toggleTask(x.ref.task.id)
  else if (x.ref.type === 'list') {
    const s = x.ref.run
    try { await markChecklistItem(s.cl, { date: s.date, slot: s.slot }, WHOLE, s.marks[WHOLE] ? null : 'done') } catch (e) { err.value = errorText(e, '保存できませんでした') }
  }
}
/** 行: 中身を開く */
// 進行中をカレンダーに帯で（実施日〜締め切り。締め切りが無ければ今日まで・User決定 2026-11-08）
const progSpans = computed(() => progressTasks.value.map(t => {
  const start = t.date || today
  const end = t.deadline ? (t.deadline < start ? start : t.deadline) : (start > today ? start : today)
  const state = t.deadline && t.deadline < today ? 'over' : isStale(t) ? 'stale' : t.progress === 'waiting' ? 'wait' : 'doing'
  return { id: t.id, text: t.text, start, end, state, future: start > today }
}))
// その日に帯がかかっている進行中（日を押したときにも出す・User 2026-11-08）
function progressOn(d: string) {
  const ids = new Set(progSpans.value.filter(s => s.start <= d && d <= s.end).map(s => s.id))
  return progressTasks.value.filter(t => ids.has(t.id))
}
// イベントの線（始まりの日〜終わりの日）。進行中の帯より上に（User決定 2026-11-11）
const monthSpans = computed(() => [
  ...aliveEvents.value.map(t => ({ id: t.id, text: t.text, start: t.date, end: t.deadline && t.deadline > t.date ? t.deadline : t.date, state: 'event' })),
  ...progSpans.value,
])
function openSpan(id: string) {
  const ev = aliveEvents.value.find(t => t.id === id)
  if (ev) { picked.value = ev; return }
  progOpen.value = progressTasks.value.find(t => t.id === id) ?? null
}
// 外から頼まれた中身を開く（無くなっていれば日だけ）
function _openOutside(it: unknown) {
  if (!isRecord(it)) return
  if (it.type === 'event') { const ev = aliveEvents.value.find(t => t.id === it.id); if (ev) picked.value = ev; return }
  if (it.type === 'task') picked.value = aliveTasks.value.find(t => t.id === it.id) ?? null
  else if (it.type === 'progress') progOpen.value = progressTasks.value.find(t => t.id === it.id) ?? null
  else if (it.type === 'list') {
    const cl = checklists.value.find(c => c.id === it.clId)
    if (cl) clRun.value = { cl, date: date.value || today, slot: typeof it.slot === 'string' ? it.slot : '' }
  }
}
onMounted(() => _openOutside(_item0))
function openItem(x: TlRow) {
  const r = x.ref
  if (r.type === 'task') picked.value = r.task   // やること・イベントとも詳細の画面（直すのは中の「直す」から・User 2026-12-06）
  else if (r.type === 'progress') progOpen.value = progressTasks.value.find(t => t.id === r.task.id) ?? null   // 行は進行中の一覧から組んでいる
  else if (r.type === 'list') clRun.value = { cl: r.run.cl, date: r.run.date, slot: r.run.slot }
  else if (r.type === 'record' && r.rec.kind === 'stock') emit('viewSession', r.rec.session)
  else if (r.type === 'live') emit('resume', r.session)
  else if (r.type === 'note') openMemo()
}

// ── ルーティン ──
const clRun = ref<ClRun | null>(null)      // ✓の画面
function openClHistory(cl: Checklist) { clRun.value = null; recOpen.value = { focus: cl } }

const people = computed(() => staffNames.value)
useLayerWhile(() => memoOpen.value, () => { memoOpen.value = false })

// ── 追加（＋）: ただ1つの入口（TaskAddSheet・種類は入れた中身で決まる・User決定 2026-11-07）──
const canCreate = computed(() => can('task.create'))
const addSheet = ref<Rec | null>(null)   // null | { startKind?, template?, checklist? }
// 過ぎた日はイベントだけ足せる（やることは過去に入れない・User決定 2026-11-11）
function openAdd(progress: unknown = false) { if (canCreate.value) addSheet.value = { startKind: progress === true ? 'progress' : (date.value || today) < today ? 'event' : '' } }
const ctOpen = ref(false)    // チェック表（ひな形）の画面
// 追加の途中でチェック表を作りに行ったら、戻るときに打った中身ごと追加へ戻す（User 2026-11-10）
let _ctBack: Rec | null = null
function toTemplates(draft: unknown) { _ctBack = draft ? { ...addSheet.value, draft } : null; addSheet.value = null; ctOpen.value = true }
function fromTemplates(extra: Rec | null = null) {
  ctOpen.value = false
  const back = _ctBack; _ctBack = null
  if (extra?.template) { addSheet.value = { template: extra.template }; return }   // お気に入りは中身をまるごと使う
  if (back || extra) addSheet.value = { ...(back || {}), ...(extra || {}) }
}
// 進行中を済みにした直後の「元に戻す」（User 2026-11-28）。数秒で消える。戻せる人・期間は完了の取り消しと同じ
const undoOf = ref<{ id: string, text: string } | null>(null)
let _undoT: ReturnType<typeof setTimeout> | undefined
function onFinished(t: Task) {
  undoOf.value = { id: t.id, text: t.text }
  clearTimeout(_undoT); _undoT = setTimeout(() => { undoOf.value = null }, 6000)
}
function undoFinish() {
  const u = undoOf.value
  undoOf.value = null; clearTimeout(_undoT)
  if (u && reopenProgress(u.id)) say(`「${u.text}」を進行中に戻しました`)
}
onUnmounted(() => clearTimeout(_undoT))
const okMsg = ref('')
let _okT: ReturnType<typeof setTimeout> | undefined
function say(m: string) { okMsg.value = m; clearTimeout(_okT); _okT = setTimeout(() => { okMsg.value = '' }, 2600) }
onUnmounted(() => clearTimeout(_okT))
function onAdded({ name, edited, removed }: { name: string, edited?: boolean, removed?: boolean }) { say(removed ? `「${name}」を消しました` : edited ? `「${name}」を直しました` : `「${name}」を足しました`) }

// ── 予定ボード（予約台帳の形・2026-11-05）──
// 空いているマス → その時間・その人で「やること」を足す
function addAt({ row, start }: { row: string, start: string }) {
  if (!canCreate.value || (date.value || today) < today) return   // 過ぎた日には足さない（User決定 2026-11-07）
  addSheet.value = { startKind: 'task', date: date.value || today, time: start, who: row === 'all' ? 'all' : `p:${row}` }
}
const _assignOfRow = (row: string) => (row === 'all'
  ? { mode: people.value.some(p => !p.owner) ? 'all' : 'anyone' }
  : { mode: 'person', id: row, name: people.value.find(p => p.id === row)?.name || '' })
const _rowOfTask = (t: Rec) => (t.assign === 'person' && people.value.some(p => p.id === t.assigneeId) ? t.assigneeId : 'all')
// 掴んでずらした（時間・終わり・担当）
function moveTask(t: unknown, { start, end, row }: { start: string, end: string | null, row: string }) {
  if (!isRecord(t)) return
  if (!canEditTask(t)) return
  editTask(t.id, { dueTime: start, endTime: end })
  if (row !== _rowOfTask(t)) setTaskAssign(t.id, _assignOfRow(row))
  const who = row === 'all' ? '全員' : (people.value.find(p => p.id === row)?.name || '')
  say(`「${t.text}」を ${start.replace(/^0/, '')}${end ? `〜${end.replace(/^0/, '')}` : ''}${row !== _rowOfTask(t) ? `・${who}` : ''} にしました`)
}
// いつかの箱から、押したマスへ（その日・その時間から30分・その人）
function placeSomeday(x: TlRow, { row, start }: { row: string, start: string }) {
  const t = x.ref.type === 'task' || x.ref.type === 'progress' ? x.ref.task : null
  if (!t || !canEditTask(t)) { err.value = 'このやることを動かせるのは、作った人と許可された人だけです'; return }
  const [h = 0, m = 0] = start.split(':').map(Number)
  const e = h * 60 + m + 30
  const end = e < 24 * 60 ? `${String(Math.floor(e / 60)).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}` : null
  editTask(t.id, { date: date.value || today, dueTime: start, endTime: end })
  setTaskAssign(t.id, _assignOfRow(row))
  say(`「${t.text}」を ${start.replace(/^0/, '')} に入れました`)
}

// ── 別の日にコピー・★ お気に入りに入れる（やること・チェック表）──
const copyOf = ref<{ kind: string, src: Rec, title: string, sub: string, source: string, who: string, slot?: string } | null>(null)
const _whoOfCl = (cl: Rec) => (cl.assign === 'person' && cl.assigneeId ? `p:${cl.assigneeId}` : 'anyone')
// 表の項目は外から来た値なので、記録の形のものだけ
const _items = (cl: Rec): Rec[] => (Array.isArray(cl.items) ? cl.items.filter(isRecord) : [])
const _personName = (id: unknown) => people.value.find(p => p.id === id)?.name || ''
function copyChecklist(cl: Rec, d: string, slot: string) {
  clRun.value = null
  copyOf.value = { kind: 'checklist', src: cl, slot, title: String(cl.name ?? ''), sub: [_items(cl).length ? `${_items(cl).length}項目` : '', slot, cl.assign === 'person' ? cl.assigneeName : ''].filter(Boolean).join(' ・ '), source: d, who: _whoOfCl(cl) }
}
/** チェック表を選んだ日に1回ずつ作る（回の時刻は選んだ回、無ければ元の時刻） */
async function _copyChecklist(cl: Rec, slot: string | undefined, dates: string[], pid: string | null) {
  for (const d of dates) {
    await saveChecklist({
      name: cl.name, items: _items(cl).map(x => ({ id: newItemId(), text: x.text })), repeat: 'none', repeatDays: null, startDate: d,
      dueTimes: slot ? [slot] : (cl.repeat === 'none' && Array.isArray(cl.dueTimes) ? cl.dueTimes : []),
      assign: pid ? 'person' : 'anyone', assigneeId: pid, assigneeName: pid ? (_personName(pid) || cl.assigneeName || '') : null,
    })
  }
}
async function doCopy({ dates, who }: { dates: string[], who: string }) {
  const c = copyOf.value
  copyOf.value = null
  if (!c) return
  const pid = who.startsWith('p:') ? who.slice(2) : null
  try {
    if (c.kind === 'task') {
      const t = c.src
      const assign = pid ? { mode: 'person', id: pid, name: _personName(pid) || t.assigneeName || '' } : { mode: people.value.some(p => !p.owner) ? 'all' : 'anyone' }
      for (const d of dates) addTask(d, t.text, assign, t.dueTime || null, { visibility: t.visibility || null, note: t.note || '' })
    } else {
      await _copyChecklist(c.src, c.slot, dates, pid)
    }
    say(`${dates.length}日にコピーしました`)
  } catch (e) { err.value = errorText(e, 'コピーできませんでした') }
}
async function favChecklist(cl: Rec) {
  const assign = cl.assign === 'person' ? { mode: 'person', id: cl.assigneeId, name: cl.assigneeName || '' } : { mode: 'all' }
  try {
    await addTemplate(_items(cl).length ? 'checklist' : 'routine', cl.name, { items: _items(cl).map(x => ({ ...x, text: String(x.text ?? '') })), repeat: cl.repeat, repeatDays: cl.repeatDays ?? null, dueTimes: cl.dueTimes ?? [], assign })
    say(`「${cl.name}」をお気に入りに入れました`)
  } catch (e) { err.value = errorText(e, 'お気に入りに入れられませんでした') }
}
</script>

<template>
  <div class="jp">
    <!-- カレンダーだけを見せる。日を押すとその日の中身が横から出て、‹ か戻るでカレンダーへ（一覧のタブはやめた・User 2026-12-06） -->
    <div ref="trackEl" :class="['jp-main', open ? 'list' : 'cal']">
      <div class="jp-pane" :inert="!open || undefined">
        <Transition :name="`jp-${dayAnim}`">
    <DayTimeline
      :key="dayKey" :date="dayKey" :active="open" :today="today" :origin="origin" :timeline="timeline" :has-extra="!!selectedWork.length" :quick="quick" :can-add="false"
      @close="closeDay" @step="stepDay" @add="openAdd()" @check="check" @open="openItem"
      @add-at="addAt" @move="moveTask" @place="placeSomeday"
    >
      <template #extra>
        <div v-for="x in selectedWork" :key="x.key" class="jp-extra"><small>{{ x.label }}{{ x.done?' · 完了':'' }}</small><b>{{ x.title }}</b></div>
      </template>
      <template v-if="dayKey === today" #notice>
        <button v-if="pendingOrders.length" type="button" class="jp-ord" @click="emit('receiveOrder', firstOrder)">
          <span>まだ入庫していない発注 {{ pendingOrders.length }}件<small>{{ _md(firstOrder?.date) }}{{ firstOrder?.supplier ? ` ${firstOrder.supplier}` : '' }} の発注を入庫にする</small></span><b>入れる <LineIcon name="right" /></b>
        </button>
      </template>
    </DayTimeline>
        </Transition>
      </div>
      <div class="jp-pane cal" :inert="open || undefined">
    <button v-if="pendingOrders.length" type="button" class="jp-ord" @click="emit('receiveOrder', firstOrder)">
      <span>まだ入庫していない発注 {{ pendingOrders.length }}件<small>{{ _md(firstOrder?.date) }}{{ firstOrder?.supplier ? ` ${firstOrder.supplier}` : '' }} の発注を入庫にする</small></span><b>入れる <LineIcon name="right" /></b>
    </button>
    <JournalMonth :today="today" :focus="date" :selected="open ? date : ''" :info="dayInfo" :spans="monthSpans" @pick="pick" @span="openSpan" />
      </div>
    </div>
    <!-- ＋は1つだけ（2枚とも画面に固定の＋を持つと重なる）。一覧ではその日に、カレンダーでは今日で追加 -->
    <button v-if="canCreate" type="button" :class="['app-fab', open ? 'dt-fab' : 'jp-fab']" :aria-label="open ? 'この日に追加' : '業務を追加'" @click="open ? openAdd() : (addSheet = { date: today })"><LineIcon name="plus" size="28" stroke="2.4" /></button>
    <p v-if="err" class="jp-err jp-toast" role="alert">{{ err }}</p>
    <Teleport to="body">
      <div v-if="memoOpen" class="jp-sheet-bg pt-fade" @click.self="memoOpen = false">
        <form class="jp-sheet pt-sheet" role="dialog" aria-label="メモ" @submit.prevent="saveMemo">
          <b class="jp-sheet-t">メモ</b>
          <textarea v-model="memoText" rows="3" class="jp-in jp-memo" aria-label="メモ" placeholder="貸切・近隣イベント・メニュー変更 など"></textarea>
          <div class="jp-row end"><button type="button" class="jp-mini" @click="memoOpen = false">やめる</button><button type="submit" class="jp-save">保存</button></div>
          <button type="button" class="jp-del" @click="deleteMemo">このメモを消す</button>
        </form>
      </div>
    </Teleport>
    <!-- やること・イベントの詳細（全面の画面・User 2026-12-06）。以前は一覧の上のシート -->
    <TaskDetailPage v-if="picked" :key="picked.id" :task-id="picked.id" @close="picked = null" @open="id => picked = { id }" />
    <ProgressSheet v-if="progOpen" :task="progOpen" @close="progOpen = null" @finished="onFinished" @edit="x => { progOpen = null; addSheet = { editTaskOf: x } }" />
    <RoutineRecords v-if="recOpen" :focus="recOpen.focus" @close="recOpen = null" @open-run="x => clRun = x" />
    <ChecklistRunSheet
      v-if="clRun" :run-slot="clRun.slot || ''" :cl="clRun.cl" :date="clRun.date" :can-copy="canCreate"
      @close="clRun = null" @history="openClHistory" @edit="cl => { clRun = null; addSheet = { editOf: cl } }" @copy="copyChecklist(clRun.cl, clRun.date, clRun.slot || '')" @fav="favChecklist(clRun.cl)"
    />
    <TaskAddSheet
      v-if="addSheet" :date="_txt(addSheet.date) || date || today" :start-kind="_txt(addSheet.startKind)" :template="_opt(addSheet.template)"
      :checklist="_opt(addSheet.checklist)" :draft="_opt(addSheet.draft)" :edit-of="_opt(addSheet.editOf)" :edit-event="_opt(addSheet.editEvent)" :edit-task-of="_opt(addSheet.editTaskOf)" :preset-time="_txt(addSheet.time)" :preset-who="_txt(addSheet.who)"
      @close="addSheet = null" @added="onAdded" @templates="toTemplates"
    />
    <ChecklistTemplatesPage v-if="ctOpen" @close="fromTemplates()" @use-checklist="t => fromTemplates({ checklist: t })" @use-template="t => fromTemplates({ template: t })" />
    <CopyDatesSheet
      v-if="copyOf" :title="copyOf.title" :sub="copyOf.sub" :source="copyOf.source" :who="copyOf.who" :everyone="false"
      @close="copyOf = null" @copy="doCopy"
    />
    <Teleport to="body">
      <Transition name="toast"><div v-if="okMsg" class="toast" data-type="success" role="status">{{ okMsg }}</div></Transition>
      <div v-if="undoOf" class="jp-undo" role="status">
        <span>「{{ undoOf.text }}」を済みにしました</span>
        <button type="button" @click="undoFinish">元に戻す</button>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.jp-extra{display:grid;gap:3px;padding:10px 14px;margin-bottom:6px;background:#f4f5f4;color:#272827;border-radius:12px;overflow-wrap:anywhere}
.jp-err { margin: 0; font-size: 12.5px; color: #b91c1c; font-weight: 700; }
/* 月の下の凡例は＋の分だけ左へ寄せる（重ならないように） */
.jp :deep(.jm-leg) { padding-right: 76px; justify-content: flex-start; padding-left: 12px; }
.jp-ord { flex: none; display: flex; align-items: center; gap: 8px; margin: 8px 12px 0; padding: 9px 12px; border: 1.5px dashed #86efac; border-radius: 12px; background: #f0fdf4; color: #166534; font: inherit; font-size: 13px; font-weight: 800; text-align: left; cursor: pointer; }
.jp-ord span { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.jp-ord small { font-size: 11.5px; font-weight: 700; color: #15803d; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.jp-ord b { flex: none; color: #15803d; }
.jp { position: relative; display: flex; flex-direction: column; height: 100%; min-height: 480px; overflow: hidden; background: var(--surface); }
.jp-main { position: relative; flex: 1; min-height: 0; display: flex; overflow: hidden; scrollbar-width: none; }   /* 指では横に動かさない（一覧のタブはやめた） */
.jp-main::-webkit-scrollbar { display: none; }
.jp-pane { position: relative; flex: 0 0 100%; width: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; scroll-snap-align: start; scroll-snap-stop: always; }
/* 前後の日は縦（次の日は下から）。一覧とカレンダーは横につながった帯（.jp-main） */
.jp-next-enter-active, .jp-next-leave-active, .jp-prev-enter-active, .jp-prev-leave-active { transition: transform var(--pt-dur, .28s) var(--pt-ease, ease); }
.jp-next-enter-from, .jp-prev-leave-to { transform: translateY(100%); }
.jp-next-leave-to, .jp-prev-enter-from { transform: translateY(-100%); }
@media (prefers-reduced-motion: reduce) { .jp-next-enter-active, .jp-next-leave-active, .jp-prev-enter-active, .jp-prev-leave-active { transition: none; } }
.jp-toast { position: absolute; left: 12px; right: 12px; bottom: 12px; z-index: 9; background: #fef2f2; border-radius: 10px; padding: 8px 10px; }
.jp-memo { min-height: 84px; padding: 8px 10px; resize: none; }
.jp-sheet-bg { position: fixed; inset: 0; z-index: 120; background: rgba(6,34,43,.4); display: flex; align-items: flex-end; justify-content: center; }
.jp-sheet { width: 100%; max-width: 600px; max-height: 90vh; overflow-y: auto; box-sizing: border-box; background: var(--surface); border-radius: 20px 20px 0 0; padding: 18px 16px calc(18px + env(safe-area-inset-bottom)); display: grid; gap: 10px; }
.jp-sheet-t { font-size: 16px; }
.jp-in { width: 100%; min-height: 42px; border: 1px solid var(--border); border-radius: 10px; padding: 0 10px; font: inherit; font-size: 15px; background: var(--surface); color: var(--text); box-sizing: border-box; }
.jp-del { min-height: 44px; border: none; background: none; color: #b91c1c; font: inherit; font-size: 14px; font-weight: 800; cursor: pointer; }
.jp-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.jp-row.end { display: flex; justify-content: flex-end; }
.jp-mini { min-height: 42px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); color: var(--text); font-weight: 700; padding: 0 14px; cursor: pointer; }
.jp-save { min-height: 42px; border: none; border-radius: 10px; background: var(--grad-btn); color: var(--on-grad); font-weight: 800; padding: 0 22px; cursor: pointer; }
.jp-undo {
  position: fixed; left: 50%; transform: translateX(-50%); bottom: calc(74px + env(safe-area-inset-bottom)); z-index: 9000;
  display: flex; align-items: center; gap: 12px; max-width: calc(100vw - 24px); box-sizing: border-box;
  padding: 10px 10px 10px 16px; border-radius: 14px; background: #2f3130; color: #fff; font-size: 13.5px; font-weight: 700;
  box-shadow: 0 8px 24px rgba(0,0,0,.25);
}
.jp-undo span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.jp-undo button { flex: none; border: none; border-radius: 9px; padding: 7px 12px; background: #fff; color: #2f3130; font: inherit; font-weight: 800; cursor: pointer; }
</style>
