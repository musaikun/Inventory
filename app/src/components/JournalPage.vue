<script lang="ts">
import { okToFinish } from '../composables/taskActions.js'
import { ref } from 'vue'
// 日誌で見ている日（外＝ホームや棚卸の詳細からもこの日を指定して開く）。'' は今日
export const journalDate = ref('')
// 日誌を開いたときは月のカレンダー（User決定 2026-11-05）。外から「この日を開いて」と頼まれたときだけ、その日を開いて始める
let _openOnMount = false
/** その日を開く（一覧。予定ボードはやめた・User 2026-11-30） */
export function openJournalDay(d: string) { journalDate.value = d; _openOnMount = true }
/** カレンダー（月）を開く（ホームの「カレンダー ›」から・User 2026-11-30） */
export function openJournalMonth() { journalDate.value = ''; _openOnMount = false }
/** 開くときに1回だけ、外から頼まれた開き方を受け取って消す（次に開くときに持ち越さない） */
function _takeMountRequest(): boolean {
  const open = _openOnMount
  _openOnMount = false
  return open
}
/** 開いている業務のカレンダーで、その日を開く（再読み込みで開き直す・nav.js の day 層） */
export const journalDayReq = ref('')
</script>

<script setup lang="ts">
import {useCalendarWork} from '../composables/useCalendarWork.js'
/**
 * 業務カレンダー（User決定 2026-10-26。形は UX-001・2027-01-02 でほかの業務の画面にそろえた）。
 * 何をやったか・これから何をするかを見る。月（JournalMonth）と、押した日の中身（DayTimeline）の2枚が横につながる。
 * 下の帯は1本で、月でも日でも同じ場所に 戻る・前・今日・次・追加 と、その日にすぐ登録する3つ（タスク・予定・繰り返し）を置く
 */
import { askConfirm } from '../composables/askConfirm.js'
import LineIcon from './LineIcon.vue'
import { computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { animateScrollLeft } from '../utils/scrollAnim.js'   // ref は上の <script> で読んでいる
import JournalMonth from './JournalMonth.vue'
import DayTimeline from './DayTimeline.vue'
import LoadMiss from './LoadMiss.vue'
import { useHomeLoad } from '../composables/useHomeLoad.js'
import WorkDock from './WorkDock.vue'
import DockNav from './DockNav.vue'
import FormPage from './FormPage.vue'
import WorkStack from './WorkStack.vue'
import WorkAdd from './WorkAdd.vue'
import { pullTemplates } from '../composables/useTemplates.js'
import { checklistsForDay, markChecklistItem, canMarkChecklist, canUnmark } from '../composables/useChecklists.js'
import { isSimple, WHOLE } from '../services/checklistSchedule.js'
import { tasksOn, eventsOn, aliveEvents, periodTasks, overdueTasks, carriedTasks, somedayTasks, dueProgress, toggleTask, canToggleTask, progressTasks, isStale, type Task } from '../composables/useTasks.js'
import { can, loadStaffNames, getSessions } from '../composables/useAuth.js'
import { useHistory } from '../composables/useHistory.js'
import { useOrders } from '../composables/useOrders.js'
import { useMovements, unreflectedOrders } from '../composables/useMovements.js'
import { useDayNotes } from '../composables/useDayNotes.js'
import { stockRecords, mergeOrders, mergeMovements, sortRecords, stockDateKey, stockWorkDays } from '../services/journalRecords.js'
import { buildDayTimeline, type TlRow, type TlLive } from '../services/dayTimeline.js'
import { isRecord } from '../composables/configShape.js'
import type { DockTile } from '../composables/workDock.js'
import { errorText } from '../utils/errorText.js'

type Rec = Record<string, unknown>

import { localDateKey } from '../utils/localDate.js'

const props = withDefaults(defineProps<{
  // 棚卸・発注の途中（今日のタイムラインに「途中」で出す）
  activeSession?: Rec | null
  activeOrderSession?: Rec | null
  stockCount?: number
  orderCount?: number
}>(), { activeSession: null, activeOrderSession: null, stockCount: 0, orderCount: 0 })
const emit = defineEmits<{ viewSession: [s: unknown], openUpgrade: [], resume: [s: unknown], receiveOrder: [o: Rec | null], close: [] }>()

const today = localDateKey()
// 外（ホーム・履歴の画面）からこの日を指定して開く。'' は月だけ
const date = journalDate
const open = ref(_takeMountRequest() && !!date.value)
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
function pick(d: string) { dayAnim.value = 'none'; date.value = d; open.value = true }
function closeDay() { open.value = false }
function goDay(d: string) { dayAnim.value = d > dayKey.value ? 'next' : 'prev'; date.value = d }
function stepDay(n: number) { const d = new Date(dayKey.value + 'T00:00:00'); d.setDate(d.getDate() + n); goDay(localDateKey(d)) }
// 帯の 前・今日・次: 月を見ていれば月、日を見ていれば日を送る
const month = ref<InstanceType<typeof JournalMonth> | null>(null)
const step = (n: number) => (open.value ? stepDay(n) : month.value?.step(n))
const toToday = () => (open.value ? goDay(today) : month.value?.goToday())
const atToday = computed(() => (open.value ? dayKey.value === today : month.value?.isThisMonth ?? true))

// ── 材料 ──
const { onDay, selectedWork, parts } = useCalendarWork(dayKey)
// 棚卸・発注の記録。取れなかったら、今ある分を残して「取得できない」と出す（0件と取り違えない）
const sessions = ref<Rec[]>([]), sessionsGot = ref({ tried: false, failed: false, load: loadSessions })
async function loadSessions() {
  let failed = false
  try { const r = await getSessions(); sessions.value = Array.isArray(r) ? r.filter(isRecord) : [] } catch { failed = true }
  sessionsGot.value = { tried: true, failed, load: loadSessions }
}
onMounted(() => { void loadSessions(); pullTemplates(); loadStaffNames() })
const { state: load, retry } = useHomeLoad([...parts, sessionsGot], () => {})
const { getSnapshotBySessionId } = useHistory()
const { getOrders } = useOrders()
const { getMovements } = useMovements()
// まだ入庫していない発注（直近30日）。業務からも気づけるように出し、押すと品目・在庫の入出庫へ入れる（User 2026-12-03）
const pendingOrders = computed(() => (can('move') && !props.activeSession ? unreflectedOrders(getOrders(), getMovements(), 30) : []))
const firstOrder = computed(() => pendingOrders.value[0] ?? null)
const _md = (d: unknown) => (typeof d === 'string' && d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '')
const orderWords = computed(() => `まだ入庫していない発注 ${pendingOrders.value.length}件`)
const orderSub = computed(() => `${_md(firstOrder.value?.date)}${firstOrder.value?.supplier ? ` ${firstOrder.value.supplier}` : ''} の発注を入庫にする`)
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
// 期間の途中の日にかかる、まだのやること（始まる日は _plain、今日は持ち越しとして出る）
const _during = (d: string) => (d === today ? [] : periodTasks.value.filter(t => !t.doneAt && t.date < d && d <= (t.deadline ?? '')))
const _running = (t: Task) => !t.doneAt && !!t.deadline && t.deadline > t.date && t.deadline >= today
const _noteText = (d: string) => { const n = getNote(d); return isRecord(n) && typeof n.text === 'string' ? n.text : '' }

/** 月のマス: 済み具合の帯と札（棚卸・発注・メモ。先の日は予定を点線） */
// 帯: 過ぎた日は 全部済み／一部／やり残し。今日から先で登録した業務があれば青の「予定あり」（User決定 2026-11-07）。
// 毎日・毎週のルーティンだけでは青にしない（どの日も青くなって見分けられない）。1回きりのやること・チェック表で数える
function dayInfo(d: string) {
  const extras=onDay(d)
  const ts = _plain(d).filter(t => d >= today || !_running(t))   // 期間の終わっていないものは、始めた日のやり残しにしない
  const ls = checklistsForDay(d)
  const total = ts.length + ls.length + extras.length
  const done = extras.filter(x=>x.done).length + ts.filter(t => t.doneAt).length + ls.filter(r => r.complete).length
  // 予定: まだのやること・チェック表。繰り返しも入れる（毎日のものは全部の日が青くなるので入れない・User 2026-11-08）
  const plans = d < today ? [] : [
    ...extras.filter(x=>!x.done&&!x.daily).map(x=>x.title),
    ...ts.filter(t => !t.doneAt && !_running(t)).map(t => t.text),   // 期間のあるものは帯で出す
    ...ls.filter(r => !r.complete && r.cl.repeat !== 'daily').map(r => r.cl.name ?? ''),
  ]
  const planned = plans.length + ts.filter(_running).length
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
  const _live = (kind: TlLive['kind'], session: Rec | null, count: number): TlLive[] => (session && can(`${kind}.start`) ? [{ kind, session, count }] : [])
  const live = isToday ? [..._live('stock', props.activeSession, props.stockCount), ..._live('order', props.activeOrderSession, props.orderCount)] : []
  const base=buildDayTimeline({
    date: d, today, tasks: [..._plain(d), ..._during(d)], lists: checklistsForDay(d), records: recordsOn(d), live,
    late: isToday ? overdueTasks(today) : [], carry: isToday ? carriedTasks(today) : [], progress: isToday ? dueProgress(today) : progressOn(d),
    note: _noteText(d), someday: isToday ? somedayTasks.value : [], events: eventsOn(d),
  })
  if(d>today) return base
  return {...base,count:base.count+selectedWork.value.length,done:base.done+selectedWork.value.filter(x=>x.done).length}
})
const works = ref<InstanceType<typeof WorkStack> | null>(null)   // 業務の詳細（ホームと同じ画面・UX-001）
const memoOpen = ref(false), memoText = ref('')
function openMemo() { memoText.value = _noteText(date.value); memoOpen.value = true }
function saveMemo() { const n = getNote(date.value); setNote(date.value, { text: memoText.value, tags: (isRecord(n) && n.tags) || [] }); memoOpen.value = false }
// その日のメモを消す（User決定 2026-11-11）
async function deleteMemo() {
  if (!await askConfirm({ title: 'この日のメモを削除しますか？', ok: '削除する', danger: true })) return
  setNote(date.value, {}); memoOpen.value = false; say('メモを削除しました')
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
  if (x.ref.type === 'task') { if (x.ref.task.doneAt || await okToFinish(x.ref.task)) toggleTask(x.ref.task.id) }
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
// イベントの線（始まりの日〜終わりの日）。進行中と、期間のあるやることの帯より上に（User決定 2026-11-11）
const monthSpans = computed(() => [
  ...aliveEvents.value.map(t => ({ id: t.id, text: t.text, start: t.date, end: t.deadline && t.deadline > t.date ? t.deadline : t.date, state: 'event' })),
  ...progSpans.value,
  ...periodTasks.value.filter(t => !t.doneAt).map(t => ({ id: t.id, text: t.text, start: t.date, end: t.deadline ?? t.date, state: (t.deadline ?? '') < today ? 'over' : 'task', future: t.date > today })),
])
function openSpan(id: string) {
  works.value?.open({ type: 'task', id })
}
// 一覧の行を押したら、その中身を開く
function openItem(x: TlRow) {
  const r = x.ref
  if (r.type === 'task' || r.type === 'progress') works.value?.open({ type: 'task', id: r.task.id })
  else if (r.type === 'list') works.value?.open({ type: 'routine', id: r.run.cl.id, date: r.run.date, slot: r.run.slot })
  else if (r.type === 'record' && r.rec.kind === 'stock') emit('viewSession', r.rec.session)
  else if (r.type === 'live') emit('resume', r.session)
  else if (r.type === 'note') openMemo()
}

// ── 追加（＋）: 種類を選んでから登録する（WorkAdd）。過ぎた日は予定だけ足せる（やることは過去に入れない・User決定 2026-11-11）──
const canCreate = computed(() => can('task.create'))
const adder = ref<InstanceType<typeof WorkAdd> | null>(null)
const addDay = computed(() => (open.value ? dayKey.value : today))
function openAdd() { if (addDay.value < today) adder.value?.open({ kind: 'event', date: addDay.value }); else adder.value?.choose({}, addDay.value) }
const quickAdd = computed((): DockTile[] => ([['task', 'タスク', 'sun'], ['event', '予定', 'date'], ['repeat', '繰り返し', 'repeat']] as const).map(([k, label, icon]) => ({
  k, label, icon, sub: `${addDay.value === today ? '今日' : _md(addDay.value)}に`,
  run: canCreate.value && (addDay.value >= today || k === 'event') ? () => adder.value?.open({ kind: k, date: addDay.value }) : undefined,
})))

const okMsg = ref('')
let _okT: ReturnType<typeof setTimeout> | undefined
function say(m: string) { okMsg.value = m; clearTimeout(_okT); _okT = setTimeout(() => { okMsg.value = '' }, 2600) }
onUnmounted(() => clearTimeout(_okT))

</script>

<template>
  <div class="jp">
    <div class="jp-view">
      <div ref="trackEl" :class="['jp-main', open ? 'list' : 'cal']">
        <div class="jp-pane" :inert="!open || undefined">
          <Transition :name="`jp-${dayAnim}`">
            <DayTimeline :key="dayKey" :date="dayKey" :active="open" :today="today" :timeline="timeline" :extra="selectedWork" :quick="quick" :load="load" @close="closeDay" @step="stepDay" @check="check" @open="openItem">
              <template v-if="dayKey === today && pendingOrders.length" #notice>
                <button type="button" class="jp-ord" @click="emit('receiveOrder', firstOrder)"><span>{{ orderWords }}<small>{{ orderSub }}</small></span><LineIcon name="right" /></button>
              </template>
            </DayTimeline>
          </Transition>
        </div>
        <div class="jp-pane cal" :inert="open || undefined">
          <JournalMonth ref="month" page :today="today" :focus="date" :selected="open ? date : ''" :info="dayInfo" :spans="monthSpans" @pick="pick" @span="openSpan">
            <button v-if="pendingOrders.length" type="button" class="jp-ord" @click="emit('receiveOrder', firstOrder)"><span>{{ orderWords }}<small>{{ orderSub }}</small></span><LineIcon name="right" /></button>
          </JournalMonth>
        </div>
      </div>
      <!-- 見出しと帯を動かさないよう、中身の下・帯の上に置く -->
      <LoadMiss v-if="load === 'failed'" class="jp-miss" @retry="retry" />
      <p v-if="err" class="jp-err" role="alert">{{ err }}</p>
    </div>
    <WorkDock :tiles="quickAdd" @back="open ? closeDay() : emit('close')">
      <template #nav><DockNav :unit="open ? '日' : '月'" :now="atToday" @step="step" @today="toToday" /></template>
      <button v-if="canCreate" type="button" class="jp-add" @click="openAdd"><LineIcon name="plus" size="19" stroke="2.6" />追加</button>
    </WorkDock>
    <FormPage v-if="memoOpen" icon="note" title="この日のメモ" ok="保存" @close="memoOpen = false" @submit="saveMemo">
      <template #head><button type="button" class="jp-del" @click="deleteMemo">削除する</button></template>
      <textarea v-model="memoText" rows="6" aria-label="メモ"></textarea>
    </FormPage>
    <WorkStack ref="works" @add="r => adder?.open(r)" />
    <WorkAdd ref="adder" />
    <Teleport to="body">
      <Transition name="toast"><div v-if="okMsg" class="toast" data-type="success" role="status">{{ okMsg }}</div></Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.jp-ord { flex: none; display: flex; align-items: center; gap: 8px; width: 100%; box-sizing: border-box; margin: 10px 0 4px; min-height: 52px; padding: 6px 12px; border: 0; border-radius: 12px; background: #dfe8f8; color: var(--text); font: inherit; font-size: 14px; font-weight: 700; text-align: left; cursor: pointer; }
.jp-ord span { flex: 1; min-width: 0; display: grid; }
.jp-ord small { font-size: 13px; font-weight: 500; color: #3f5a62; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.jp { display: flex; flex-direction: column; height: 100%; overflow: hidden; background: var(--bg); }
.jp-view { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.jp-main { position: relative; flex: 1; min-height: 0; display: flex; overflow: hidden; scrollbar-width: none; }   /* 指では横に動かさない（一覧のタブはやめた） */
.jp-main::-webkit-scrollbar { display: none; }
.jp-pane { position: relative; flex: 0 0 100%; width: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; scroll-snap-align: start; scroll-snap-stop: always; }
/* 前後の日は縦（次の日は下から）。日と月は横につながった帯（.jp-main） */
.jp-next-enter-active, .jp-next-leave-active, .jp-prev-enter-active, .jp-prev-leave-active { transition: transform var(--pt-dur, .28s) var(--pt-ease, ease); }
.jp-next-enter-from, .jp-prev-leave-to { transform: translateY(100%); }
.jp-next-leave-to, .jp-prev-enter-from { transform: translateY(-100%); }
@media (prefers-reduced-motion: reduce) { .jp-next-enter-active, .jp-next-leave-active, .jp-prev-enter-active, .jp-prev-leave-active { transition: none; } }
.jp-err { position: absolute; left: 12px; right: 12px; bottom: 10px; z-index: 9; margin: 0; padding: 10px 14px; border-radius: 12px; background: #fde7e4; color: #a11d1d; font-size: 14px; font-weight: 700; }
.jp-miss { flex: none; padding: 0 18px; }
.jp-del { color: #b42318; }
/* 低い画面（横向き）では、すぐ登録する3つをしまって中身を広く取る（追加から選べる） */
@media (max-height: 600px) { .jp :deep(.wd-g) { display: none; } }
</style>
