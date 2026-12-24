<script setup lang="ts">
import type {RegistrationTargets} from '../composables/quickRegistration.js'
/**
 * トップ（ホーム）。アプリを開いて最初の画面（User決定 2026-10-07・モック docs/mocks/home-top.html）。
 * - 上部: アイコンと同じ「暗い地に光る輪」に、日付・天気（あいさつはやめて帯を低くした・User決定 2026-10-30）
 * - 本日の状況: 輪（本日の分の済み）と、今日のやること・定期・期限切れ・持ち越し・進行中を同じ形の進み具合の棒で1列に
 *   （済んだものは出さない。札は 遅れ／本日まで／明日まで だけ。進行中は「予定ではここまで」の印）。
 *   以前の「今日のやること」と「店の今」を1枚にした（User決定 2026-11-12・D-042・モック docs/mocks/home-status.html。並べ方は services/homeStatus.js）
 * - ボードは廃止（User決定 2026-11-06）。貼り紙のデータとサーバーはそのまま（消していない）
 * - 棚卸・発注が始まっていれば、ショートカットのアイコンで知らせる（進行中のカードはやめた・User決定 2026-10-27）。
 *   だれかがルームに入っていれば「進行中」（外の輪が回る）、だれもいなければ「中断中」（光って止まっている）
 * - メニュー（以前のショートカット）: 業務／在庫／棚卸／発注／品目リスト整理／スタッフ／帳票／取り込み（以前は「データ」1枚）／レポート／設定（説明文なし・User決定 2026-10-26）。
 *   下のタブはやめ、業務・在庫もここから開く（D-047・User決定 2026-11-28）。レポート・設定もここから（2026-11-27）
 *   管理者には「スタッフ」も（承認待ちの数。管理から移した・User決定 2026-10-14）
 * 棚卸・発注は在庫タブの今のボタンからも始められる（両方に置く・User決定）。
 */
import ModeTabs from './ModeTabs.vue'
import { edgeTouchStart, edgeTouchEnd } from '../utils/edgeSwipe.js'
import LineIcon from './LineIcon.vue'
import TaskClaimButton from './TaskClaimButton.vue'
import HomeRowSub from './HomeRowSub.vue'
import {homeUpcoming} from '../services/homeUpcoming.js'
import GroupTasks from './GroupTasks.vue'
import PersonalTasks from './PersonalTasks.vue'
import HomeNotices from './HomeNotices.vue'
import HomeOrder from './HomeOrder.vue'
import { ref, nextTick, computed, watch, onMounted, onUnmounted } from 'vue'
import AppWordmark from './AppWordmark.vue'
import { isAssignedToMe, tasksOn, eventsOn, overdueTasks, carriedTasks, isMarkedByMe, pullTasks, progressTasks, isNewTask } from '../composables/useTasks.js'
import { checklistsForDay, carriedRoutines, pullChecklists, checklists, checklistRuns } from '../composables/useChecklists.js'
import { routineCells, repeatLabel } from '../services/checklistSchedule.js'
import { homeStatus, type HomeRow, type HomeEvent, type HomeRef } from '../services/homeStatus.js'
import { storeName, isAuthenticated, isAdmin, can, canSeeReport, staffNames, loadStaffNames } from '../composables/useAuth.js'
import { aliveTasks, isAutoTask } from '../composables/useTasks.js'
import { useHistory } from '../composables/useHistory.js'
import { useWeather } from '../composables/useWeather.js'
import { localDateKey } from '../utils/localDate.js'
import { useSortSetup } from '../composables/useSortSetup.js'
import { useConfig } from '../composables/useConfig.js'
import { syncAutoTasks } from '../composables/useAutoTasks.js'
import { aiTiles, SOON_TILES, openMenuExtra } from '../composables/aiMenu.js'
import HomeBackground from './HomeBackground.vue'
import HomeMenuGrid from './HomeMenuGrid.vue'
import HomeSortSheet from './HomeSortSheet.vue'
import { useRouteMigrate, migrateAsked } from '../composables/useRouteMigrate'
import { useHomePages } from '../composables/useHomePages'
import { useQuickCheck } from '../composables/useQuickCheck'

type Rec = Record<string, unknown>
const props = withDefaults(defineProps<{
  activeSession?: Rec | null
  activeOrderSession?: Rec | null
  orderDeadline?: string   // 今日が発注日なら締切（'' は発注日でない）
  isOrderDay?: boolean
  reorderCount?: number
  startingKind?: string | null
  live?: Rec | null   // 棚卸のルームの状態（このセッションのときだけ）。人がいれば「進行中」
  liveOrder?: Rec | null
  // 品目がまだ1つも無い店（登録した直後）。最初の一歩をホームに出す（User 2026-11-13）
  firstRun?: boolean
  // 業務・在庫などがホームの上に重なっているとき（背景の動きを止める）
  covered?: boolean
}>(), { activeSession: null, activeOrderSession: null, orderDeadline: '', isOrderDay: false, reorderCount: 0, startingKind: null, live: null, liveOrder: null, firstRun: false, covered: false })
const emit = defineEmits<{ go: [k: string], stock: [], order: [], resume: [s: Rec], add: [targets:RegistrationTargets], copyPersonal:[draft:{name:string,day:string}], openCalendar: [], openItem: [r: unknown], firstImport: [], firstCount: [] }>()

// 一覧を取り込めたら、はじめにやること等を自動で登録（User決定 2026-11-29・useAutoTasks）。担当の名前も読む（業務を開かずに足しても担当を選べる・User 2026-12-15）
const _tasksPulled = ref(false)
onMounted(() => { pullTasks().then(ok => { if (ok) _tasksPulled.value = true }); pullChecklists(); loadStaffNames() })

// ── 日付（あいさつは出さない・User決定 2026-10-30）──
const now = new Date()
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const dateLabel = `${now.getMonth() + 1}/${now.getDate()}（${WEEK[now.getDay()]}）`

const { state: weatherState } = useWeather()
const groups=ref<InstanceType<typeof GroupTasks>|null>(null)
const notices = ref<InstanceType<typeof HomeNotices> | null>(null)
const personal = ref<InstanceType<typeof PersonalTasks> | null>(null)
const solo = computed(()=>staffNames.value.length===1 && staffNames.value[0]?.owner===true)
function addFromHome() {
  if (!can('task.create')) return personal.value?.open()
  const targets:RegistrationTargets={}
  if(personal.value?.ready) targets.personal=item=>personal.value?.save({op:'add',...item})??Promise.resolve(false)
  if(groups.value?.ready) targets.group=item=>groups.value?.save({op:'add',...item})??Promise.resolve(false)
  if(notices.value?.ready) targets.notice=item=>notices.value?.save({op:'add',...item})??Promise.resolve(false)
  emit('add',targets)
}
const today = localDateKey()
const wx = computed(() => {
  const w = weatherState.weather?.[today]
  if (!w) return null
  const t = w.tempHi != null ? `${Math.round(w.tempHi)}°` : ''
  const pop = w.pop != null ? `降水 ${w.pop}%` : ''
  // 上部は1行なので気温だけ出す。全部（地名・降水）は押さえたときの説明に（User決定 2026-11-28）
  return { icon: w.icon, short: t, text: [t, weatherState.loc?.name || '', pop].filter(Boolean).join(' ・ ') }   // アイコンは線のアイコンで（2026-11-05）
})

// ── 今日のやること ──
const todays = computed(() => tasksOn(today))
const late = computed(() => overdueTasks(today))
// 気になる順の一覧（今の時刻は1分ごとに更新して、遅れを数え直す）
const nowHm = ref('')
const _nowDay = ref(localDateKey())   // 日付が変わったら、開きっぱなしの判定をし直す
const _tickNow = () => { const d = new Date(); _nowDay.value = localDateKey(d); nowHm.value = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
_tickNow()
let _nowTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => { _nowTimer = setInterval(_tickNow, 60_000) })
onUnmounted(() => clearInterval(_nowTimer))

// ── 背景（月ごとの色とモチーフ・動きを止めるとき）→ HomeBackground.vue

// ── 背景はスクロールや画面の切り替えでは動かさない（操作とは関係なく、ゆっくり動くだけ・User 2026-11-28）
const bodyEl = ref<HTMLElement | null>(null)
// 本日の状況: 欄を4つに分け、1件ずつカードで全部並べる（下へスクロールして見る・「ほか n件」はやめた・User 2026-12-06）
//   イベント／今日のやること（本日まで・定期を含む）／進行中／過ぎたタスク（期限を過ぎて済んでいないもの）
// 定期の表の名前・項目は外から来た値（無ければ空として渡す）
const _dayLists = () => checklistsForDay(today).map(d => ({ ...d, cl: { ...d.cl, name: d.cl.name ?? '', items: Array.isArray(d.cl.items) ? d.cl.items : undefined } }))
const all = computed(() => homeStatus({
  today, now: nowHm.value,
  tasks: todays.value, overdue: late.value, carry: carriedTasks(today),
  checklists: _dayLists(), carried: carriedRoutines(today), progress: progressTasks.value, events: eventsOn(today),
  isDone: t => (t.assign === 'all' ? isMarkedByMe(t) || !!t.doneAt : !!t.doneAt),
}, 9999, 9999))
const _isAutoRow = (r: HomeRow) => r.ref?.type === 'task' && isAutoTask({ id: r.ref.id })
const homeList = ref<HTMLElement>()
const sectionOrder = ref(0), taskOrder = ref(0)
async function changeOrder(group:number, value:number) {
  const list = homeList.value
  if (!list) return
  const nodes = [...list.querySelectorAll<HTMLElement>(group ? '.td .ht-card' : '.ht-box')]
  const before = nodes.map(el=>el.getBoundingClientRect().top)
  if (group) taskOrder.value = value
  else sectionOrder.value = value
  await nextTick()
  if (typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  nodes.forEach((el,i)=>{
    const delta = (before[i] ?? 0)-el.getBoundingClientRect().top
    if (delta) el.animate?.([{transform:'translateY('+delta+'px)'},{transform:'none'}],{duration:300,easing:'ease-out'})
  })
}
const pendingBox = ref<HTMLDetailsElement>()
function locateHandoff(id:string) {
  const box = pendingBox.value
  if (!box) return
  box.open = true
  const row = Array.from(box.querySelectorAll('button')).find(b => b.dataset.handoff === id)
  if (!row) return
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  row.focus({preventScroll:true})
  row.scrollIntoView({block:'nearest',inline:'nearest',behavior:reduced ? 'instant' : 'smooth'})
  const highlight = () => row.animate(reduced ? [{background:'#ffedc8'}, {background:'transparent'}] :
    [0,-5,5,-3,3,0].map(x=>({transform:'translateX('+x+'px)',background:'#ffedc8'})), {duration:400})
  const list = homeList.value
  if (!list || reduced) { highlight(); return }
  let timeout = 0
  const wait = () => {
    clearTimeout(timeout)
    timeout = window.setTimeout(() => { list.removeEventListener('scroll',wait); highlight() },90)
  }
  list.addEventListener('scroll',wait)
  wait()
}
const upcoming=computed(()=>homeUpcoming(aliveTasks.value,_nowDay.value))
const handoffs = computed(() => aliveTasks.value.filter(t => t.rework === 'received' || t.reassignment || !t.doneAt && (t.handoff === 'received' || t.handoff === 'declined')))
const tasksById = computed(() => new Map(aliveTasks.value.map(t => [t.id,t])))
const mineIds = computed(()=>new Set(aliveTasks.value.filter(t=>isAssignedToMe(t)).map(t=>t.id)))
function displayWho(r:HomeRow) {
  return 'id' in r.ref && mineIds.value.has(r.ref.id) ? '' : r.who
}
const status = computed(() => {
  const a = all.value
  // アプリが登録したやること（導線に入っていない品目・開きっぱなしなど）は、今日のやることに混ぜず「アプリから」の欄へ（User 2026-12-07）
  const app = a.rows.filter(_isAutoRow)
  const rest = a.rows.filter(x => !_isAutoRow(x))
  const rows = rest.filter(x => x.kind !== '進行中' && !x.past)
  if (taskOrder.value === 1) rows.sort((x,y)=>(x.time||'99').localeCompare(y.time||'99'))
  if (taskOrder.value === 2) rows.sort((x,y)=>x.who.localeCompare(y.who,'ja'))
  if (taskOrder.value === 3) rows.sort((x,y)=>x.title.localeCompare(y.title,'ja'))
  return { ...a, rows, app, prog: rest.filter(x => x.kind === '進行中'), past: rest.filter(x => x.past), todayCount: rows.length }
})
// ルーティン（毎日・毎週・毎月）の実施の表。1マス＝予定の1回分（毎日も毎月25日も同じ見え方）。ルーティンがあるときだけ出す（User 2026-12-07）
const ROUTINE_CELLS = 14
const routines = computed(() => checklists.value
  .filter(cl => !cl.paused && ['daily', 'weekly', 'monthly'].includes(String(cl.repeat)))
  .map(cl => {
    const cells = routineCells(cl, checklistRuns.value, { today, n: ROUTINE_CELLS })
    const past = cells.filter(c => c.status !== 'open')
    return { cl, cells, label: repeatLabel(cl), done: past.filter(c => c.status === 'done').length, total: past.length }
  })
  .filter(r => r.cells.length))
type Routine = (typeof routines.value)[number]
const CELL_LABEL: Record<string, string> = { done: '済み', partial: '途中', none: '手つかず', open: 'まだ' }
const routineToday=computed(()=>{
  const slots=_dayLists().filter(d=>d.cl.repeat!=='none').flatMap(d=>d.slots)
  return slots.length?'今日 '+slots.filter(s=>s.complete).length+'/'+slots.length+'回':''
})
const routineAria = (r: Routine) => `${r.cl.name}（${r.label}）直近${r.total}回のうち${r.done}回済み`
function openRoutine(r: Routine) {
  const last = r.cells[r.cells.length - 1]
  emit('openItem', { type: 'list', clId: r.cl.id, slot: last?.slot || '', date: last?.date })
}
// 「新」: 他の人が足して、この端末でまだ開いていないもの（開くと消える・User 2026-12-06）
const isNew = (r: { ref: HomeRef }) => { const f = r.ref; return (f.type === 'task' || f.type === 'event' || f.type === 'progress') && isNewTask(aliveTasks.value.find(t => t.id === f.id)) }

// ── 2画面（本日の状況 / メニュー）。横に1画面ずつ止まる（D-066・2026-12-05。以前は上下 2026-11-28）→ useHomePages
const { page, pageProgress, goPage } = useHomePages(bodyEl)

const BAR_PCT = (x: number) => `${Math.round(x * 100)}%`

const hmLabel = (t: unknown) => String(t || '').replace(/^0/, '')
// 行の2行目: 子タスクなど → 進行中の待ち・最後の経過（担当とメモの印は HomeRowSub）。今日の日付は右に出すので省く。イベントは期間・備考
const rowSub = (r: HomeRow) => [r.tag && r.time ? r.words || hmLabel(r.time) : '', r.left, r.kind !== '進行中' && !r.right.startsWith('本日') ? r.right : '', r.note].filter(Boolean).join(' ・ ')
const evSub = (e: HomeEvent) => [e.right.startsWith('本日') ? '' : e.right, e.note].filter(Boolean).join(' ・ ')
// 今の時刻の線を入れる位置（その行の前）。時刻つきの行が今より後に無ければ出さない
const nowIdx = computed(() => taskOrder.value > 1 ? -1 : status.value.rows.findIndex(r => !r.tag && r.time && r.time >= nowHm.value))
// ○ でその場で済み・元に戻す（定期は開いて付ける。進行中は子タスクが残っていれば確かめる）→ useQuickCheck
const { quickable, quickCheck, undoOf, undoCheck, doneKeys } = useQuickCheck(r => emit('openItem', r))

// 承認待ち（参加申請のやることのうち、まだ決まっていないもの）
const joinWaiting = computed(() => aliveTasks.value.filter(t => t.kind === 'staff_join' && !t.doneAt).length)

// ── ショートカット ──
const { routeStats } = useSortSetup()
const { config: _cfg, itemCount: _itemCount, hideCandidateCount } = useConfig()
// 前の日に始めて終えていない棚卸・発注（開きっぱなし）も自動のやることに（User 2026-12-06）
const _stale = (sess: Rec | null) => {
  if (!sess?.id || !sess.startedAt) return null
  const day = localDateKey(new Date(String(sess.startedAt)))
  return day < _nowDay.value ? { id: String(sess.id), day } : null
}
// 最後に完了した棚卸の日（「棚卸が1か月以上ありません」に使う・User 2026-12-07）
const { getSnapshots } = useHistory()
const _lastStock = computed(() => { const d = getSnapshots()[0]?.date; return typeof d === 'string' && d ? d : null })
const _autoState = computed(() => ({
  hasItems: !!_cfg.isCustom && _itemCount.value > 0, places: routeStats.value.places.length, missing: routeStats.value.missing,
  staleStock: _stale(props.activeSession), staleOrder: _stale(props.activeOrderSession), day: _nowDay.value, lastStock: _lastStock.value,
}))
watch([_tasksPulled, () => JSON.stringify(_autoState.value)], () => { if (_tasksPulled.value) syncAutoTasks(_autoState.value) })
// 品目リスト整理 = 棚卸の導線（店に1つ）と、品目並び替え（仕入先など2つまで）の2つに分ける（User決定 2026-10-30）。シートは HomeSortSheet
const { hasRoute, migrateFrom } = useRouteMigrate()
const sortBadge = computed(() => {
  const miss = can('sort') && hasRoute.value ? routeStats.value.missing : 0
  const cand = hideCandidateCount.value
  // 導線外と非表示の候補は、別々の印で見せる（まとめて「整理 n」にしない・User 2026-12-07）
  const out = []
  if (miss) out.push({ text: `導線 ${miss}`, kind: 'red' })
  if (cand) out.push({ text: `非表示候補 ${cand}`, kind: 'red' })
  if (!out.length && can('sort') && routeStats.value.total && !hasRoute.value) out.push({ text: '数える順 まだ', kind: 'cy' })
  return out
})
const sheet = ref('')   // '' | 'sort'（導線か並び替えか）| 'cls'（品目並び替え）| 'migrate'
// 始まっている棚卸・発注: だれかがルームに入っていれば進行中、いなければ中断中
const _inRoom = (room: Rec | null) => { const p = room?.participants; return Array.isArray(p) && p.length > 0 }
const stockLive = computed(() => !!props.activeSession && _inRoom(props.live))
const orderLive = computed(() => !!props.activeOrderSession && _inRoom(props.liveOrder))
const _runBadge = (live: boolean, kind: string) => ({ text: live ? '数えています' : '中断中', kind: live ? `${kind} live` : kind })
// 業務・在庫は以前の下部ナビのタブ。タブをやめてメニューの先頭に置いた（User決定 2026-11-28）。
// 業務の数は以前のナビのバッジと同じ: 他の端末が足したやることがあれば「新着」、無ければ今日のまだの数
const shortcuts = computed(() => [
  // 業務はメニューに置かない。ホームの本日の状況（一覧・カレンダー）から開く（User 2026-11-30）
  // 他と同じ線のアイコン（以前は濃い紺で塗っていて、何かの途中に見えた・User 2026-12-03）
  // 品目・在庫（品目の一覧・設定・今の数・入出庫・発注点・User決定 2026-12-03）
  // 棚卸の最中は在庫を直せない（入出庫を止める）ので、アイコンの中に鍵（User 2026-12-05）
  { key: 'inventory', label: '品目・在庫', lock: !!props.activeSession, d: ['M3 8l9-5 9 5v8l-9 5-9-5z', 'M3 8l9 5 9-5M12 13v8'] },
  { key: 'stock', label: '棚卸', run: !!props.activeSession, live: stockLive.value,
    badge: props.activeSession ? _runBadge(stockLive.value, 'cy') : null,
    d: ['M9 4h6v3H9zM7 5H5v15h14V5h-2', 'M8 12l2.5 2.5L16 9'] },
  { key: 'order', label: '発注', ord: true, run: !!props.activeOrderSession, live: orderLive.value,
    badge: props.activeOrderSession ? _runBadge(orderLive.value, 'or') : (props.orderDeadline ? { text: props.orderDeadline, kind: 'or' } : null),
    d: ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6M9 12h6'] },
  ...aiTiles.value,   // AI とつなぐ（目立つよう発注の次・User 2026-12-15）
  // 品目リスト整理（並び替え）。名前は「数える順」から変えた（ぱっと見て意味が分からない・User決定 2026-10-28）。在庫タブから移した。振り分けが終わるまで残りの数を出す（光らせると棚卸の中断中と紛れるので印だけ・User決定 2026-10-27）
  // 印は導線のこと: まだ無ければ「順番 未設定」（「まだ」だけでは何がまだか読めない・User 2026-11-14）、あって入っていない品目があればその数（品目を足したら気づける・User決定 2026-10-30）
  // 「並べ方」→「品目整理」（D-067・User 2026-12-05）。並べ方に加えて非表示もここだけで扱う。非表示の候補があれば数を出す
  ...(can('sort') || can('item.edit') ? [{ key: 'sort', label: '品目整理', badges: sortBadge.value,
    d: ['M4 6h10M4 12h16M4 18h7', 'M17 15l3 3-3 3'] }] : []),
  ...(isAuthenticated.value && isAdmin.value ? [{
    key: 'staff', label: 'スタッフ',
    badge: joinWaiting.value ? { text: String(joinWaiting.value), kind: 'red' } : null, hot: !!joinWaiting.value,
    d: ['M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M2 21v-1a6 6 0 0 1 12 0v1', 'M16 3.5a4 4 0 0 1 0 7M22 21v-1a6 6 0 0 0-4-5.6'],
  }] : []),
  // 帳票（書き出す）と取り込みは別の2枚（取り込みも品目・納品・棚卸と種類がある・User決定 2026-12-04。以前は1枚の「データ」から2択）
  ...(can('item.admin') ? [
    { key: 'export', label: '帳票', d: ['M7 3h7l4 4v14H7z', 'M14 3v4h4', 'M10 12h5M10 16h5'] },
    { key: 'import', label: '取り込み', d: ['M12 4v11', 'M8 11l4 4 4-4', 'M4 17v3h16v-3'] },
  ] : []),
  // レポート（在庫分析）。金額を見られる人だけ（以前は下部ナビのタブ・User決定 2026-11-27）
  ...(canSeeReport.value ? [{ key: 'report', label: 'レポート', d: ['M5 20V10M12 20V4M19 20v-7'] }] : []),
  // 履歴（棚卸・発注／入出庫／済んだ業務。業務は「これから」、履歴は「これまで」・User決定 2026-11-29）
  { key: 'history', label: '履歴', d: ['M3 12a9 9 0 1 0 3-6.7L3 8', 'M3 3v5h5', 'M12 7v5l3 2'] },
  // 設定（以前は下部ナビのタブ。ここから重ねて開く画面にした・User決定 2026-11-27）
  { key: 'settings', label: '設定',
    d: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z'] },
  ...SOON_TILES,   // 仮のメニュー（LINE bot・HACCP。準備中）
])
function onShortcut(k: string) {
  // 分類がまだ1つも無ければ、並び方の説明と名前の入力を出す（User決定 2026-10-28）
  if (k === 'sort') { sheet.value = can('sort') && migrateFrom.value && !migrateAsked() ? 'migrate' : 'sort'; return }
  if (k === 'stock') { props.activeSession ? emit('resume', props.activeSession) : emit('stock'); return }
  if (k === 'order') { props.activeOrderSession ? emit('resume', props.activeOrderSession) : emit('order'); return }
  if (!openMenuExtra(k)) emit('go', k)
}
</script>

<template>
  <div class="ht">
    <HomeBackground :covered="covered" />
    <!-- 上部は1行だけ（名前・店名・日付・天気・User決定 2026-11-28） -->
    <header class="ht-hd">
      <AppWordmark :size="20" />
      <span v-if="storeName" class="ht-store">{{ storeName }}</span>
      <span class="ht-when"><span>{{ dateLabel }}</span><span v-if="wx" class="ht-wx" :title="wx.text"><LineIcon :name="wx.icon" />{{ wx.short }}</span></span>
    </header>

    <!-- 2画面の切り替え。上のタブか、横に払う（D-066）。PC では2つを並べるので出さない -->
    <ModeTabs
      class="ht-modes" label="ホームの画面" :model-value="page === 1 ? 'menu' : 'today'" :progress="pageProgress"
      :tabs="[{ k: 'today', label: '本日の状況' }, { k: 'menu', label: 'メニュー' }]"
      @update:model-value="k => goPage(k === 'menu' ? 1 : 0)"
    />
    <!-- 上部は止めたまま、ここから下だけが横に動く（2画面・D-046・D-066） -->
    <div ref="bodyEl" class="ht-body" @touchstart.passive="edgeTouchStart" @touchend="edgeTouchEnd" @touchcancel="edgeTouchEnd">
    <!-- 1枚目: 本日の状況。全件を出し、中で下へスクロールする（User 2026-12-06） -->
    <div class="ht-page p1" aria-label="本日の状況">
    <!-- 本日の状況（以前の「今日のやること」と「店の今」を1枚に・User決定 2026-11-12・D-042）。
         欄ごとに1件ずつカードを並べ、全部をここで見る（下へスクロール・User 2026-12-06）。カードを押すと詳細の画面 -->
    <section class="ht-today" aria-label="本日の状況">
        <div ref="homeList" class="ht-list" :data-priority="sectionOrder">
        <details ref="pendingBox" v-if="handoffs.length" class="ht-box ap" style="order:-4">
          <summary class="ht-bxh"><b>要確認</b><span>{{ handoffs.length }}</span></summary>
          <button v-for="t in handoffs" :data-handoff="t.id" :key="t.id" class="ht-card" type="button" @click="emit('openItem', {type:t.progress ? 'progress' : 'task', id:t.id})">
            <span class="ht-nm"><span class="ht-t1"><b>{{ t.text }}</b></span>
              <span class="ht-t2">{{ t.rework === 'received' ? '再対応の依頼' : t.reassignment ? (isAssignedToMe(t) ? '担当変更・あなたが担当です' : '担当変更・担当から外れました') : t.handoff === 'received' ? '引き継ぎ依頼' : '辞退されました・あなたが担当です' }}</span>
            </span><span class="ht-go" aria-hidden="true">›</span>
          </button>
        </details>
        <section v-if="status.events.length" class="ht-box ev" aria-label="イベント">
          <header class="ht-bxh"><b>本日の予定</b><span>{{ status.eventCount }}</span></header>
          <button v-for="e in status.events" :key="e.key" type="button" class="ht-card ht-evr" :data-key="e.key" :aria-label="`${e.title}を開く`" @click="emit('openItem', e.ref)">
            <span class="ht-evt">{{ e.time ? hmLabel(e.time) : '終日' }}<small v-if="e.endTime">〜{{ hmLabel(e.endTime) }}</small></span>
            <span class="ht-nm">
              <span class="ht-t1"><b>{{ e.title }}</b><i v-if="isNew(e)" class="ht-nw">新</i></span>
              <span v-if="evSub(e)" class="ht-t2">{{ evSub(e) }}</span>
            </span>
            <span v-if="e.ends && !e.right.startsWith('本日')" class="ht-rt today">本日まで</span>
            <span class="ht-go" aria-hidden="true">›</span>
          </button>
        </section>

        <GroupTasks ref="groups" />
        <PersonalTasks ref="personal" @copy="draft=>emit('copyPersonal',draft)" />
        <section class="ht-box td" aria-label="今日のやること">
          <header class="ht-bxh"><b>今日のタスク</b><span>{{ status.todayCount }}</span></header>
          <template v-for="(r, i) in status.rows" :key="r.key">
            <div v-if="i === nowIdx" class="ht-now" aria-hidden="true">{{ nowHm }}</div>
            <div :class="['ht-card', { done: doneKeys.has(r.key) }]" :data-key="r.key">
              <button type="button" :class="['ht-ck', { open: !quickable(r) }]" :aria-label="quickable(r) ? `${r.title}を済みにする` : `${r.title}を開く`" @click="quickCheck(r)">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
              </button>
              <button type="button" class="ht-nm" :aria-label="`${r.title}を開く`" @click="emit('openItem', r.ref)">
                <span class="ht-t1"><b>{{ r.title }}</b><em v-if="r.kind" class="ht-kd">{{ r.kind }}</em><i v-if="isNew(r)" class="ht-nw">新</i></span>
                <HomeRowSub :who="displayWho(r)" :memo="r.memo" :sub="rowSub(r)" />
              </button>
              <TaskClaimButton v-if="r.ref.type === 'task' || r.ref.type === 'progress'" :task="tasksById.get(r.ref.id)" @attention="locateHandoff" />
              <span :class="['ht-rt', r.tag?.k]">{{ r.tag ? r.tag.label : r.time ? r.words || hmLabel(r.time) : '' }}</span>
            </div>
          </template>
          <span v-if="!status.rows.length" class="ht-none">今日のタスクはありません</span>
        </section>

        <!-- 進行中（何日かかけて進める業務）。○で済み（子タスクが残っていれば確かめる・User 2026-12-07） -->
        <section v-if="status.prog.length" class="ht-box pg" aria-label="進行中">
          <header class="ht-bxh"><b>進行中</b><span>{{ status.progressCount }}</span></header>
          <div v-for="r in status.prog" :key="r.key" :class="['ht-card', { done: doneKeys.has(r.key) }]" :data-key="r.key">
            <button type="button" :class="['ht-ck', { open: !quickable(r) }]" :aria-label="quickable(r) ? `${r.title}を済みにする` : `${r.title}を開く`" @click="quickCheck(r)">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
            </button>
            <button type="button" class="ht-nm" :aria-label="`${r.title}を開く`" @click="emit('openItem', r.ref)">
              <span class="ht-t1"><b>{{ r.title }}</b><i v-if="isNew(r)" class="ht-nw">新</i></span>
              <span class="ht-bar"><i :style="{ width: BAR_PCT(r.pct) }"></i><s v-if="r.plan != null" :style="{ left: BAR_PCT(r.plan) }"></s></span>
              <HomeRowSub :who="displayWho(r)" :memo="r.memo" :sub="rowSub(r)" />
            </button>
            <TaskClaimButton v-if="r.ref.type === 'task' || r.ref.type === 'progress'" :task="tasksById.get(r.ref.id)" @attention="locateHandoff" />
            <span :class="['ht-rt', r.tag?.k || 'prog']">{{ r.tag ? r.tag.label : r.right.replace(' 締め切り未定', '') }}</span>
          </div>
        </section>

        <!-- ルーティンの実施の表（1マス＝1回分・左が古い・ルーティンがあるときだけ・User 2026-12-07） -->
        <section v-if="routines.length" class="ht-box rt" aria-label="ルーティン">
          <header class="ht-bxh"><b>ルーティン</b><span>{{ routineToday ? routineToday+' · ' : '' }}直近{{ ROUTINE_CELLS }}回</span></header>
          <button v-for="r in routines" :key="r.cl.id" type="button" class="ht-card ht-rtn" :aria-label="routineAria(r)" @click="openRoutine(r)">
            <span class="ht-nm">
              <span class="ht-t1"><b>{{ r.cl.name }}</b></span>
              <span class="ht-t2">{{ r.label }}</span>
            </span>
            <span class="ht-hm" aria-hidden="true">
              <i v-for="c in r.cells" :key="c.date + c.slot" :class="c.status" :title="`${c.date.slice(5).replace('-', '/')}${c.slot ? ' ' + c.slot : ''} ${CELL_LABEL[c.status]}`"></i>
            </span>
            <span class="ht-rt">{{ r.done }}/{{ r.total }}</span>
          </button>
        </section>

        <details v-if="upcoming.length" class="ht-box future">
          <summary class="ht-bxh"><b>これからの7日間</b><span>{{ upcoming.length }}</span></summary>
          <button v-for="x in upcoming" :key="x.id+x.date" type="button" class="ht-card" @click="emit('openItem',{type:x.type,id:x.id})">
            <span class="ht-nm"><span class="ht-t2">{{ x.date.slice(5).replace('-','/') }} {{ x.words }} · {{ x.kind }}</span><b>{{ x.title }}</b></span>
          </button>
        </details>
        <!-- お知らせ: 店のお知らせと、アプリから。アプリから＝ アプリが自動で登録したやること（管理者だけ・済みにするだけ・User 2026-12-07） -->
        <HomeNotices ref="notices" :extra="status.app.length">
          <div v-for="r in status.app" :key="r.key" :class="['ht-card', { done: doneKeys.has(r.key) }]" :data-key="r.key">
            <button type="button" :class="['ht-ck', { open: !quickable(r) }]" :aria-label="quickable(r) ? `${r.title}を済みにする` : `${r.title}を開く`" @click="quickCheck(r)">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
            </button>
            <button type="button" class="ht-nm" :aria-label="`${r.title}を開く`" @click="emit('openItem', r.ref)">
              <span class="ht-t1"><b>{{ r.title }}</b></span>
            </button>
          </div>
        </HomeNotices>

        <!-- 過ぎたタスク: 期限を過ぎて、まだ済んでいないもの（User 2026-12-06） -->
        <details v-if="status.past.length" class="ht-box ps" aria-label="過ぎたタスク">
          <summary class="ht-bxh"><b>期限超過</b><span>{{ status.past.length }}</span></summary>
          <div v-for="r in status.past" :key="r.key" :class="['ht-card', { done: doneKeys.has(r.key) }]" :data-key="r.key">
            <button type="button" :class="['ht-ck', { open: !quickable(r) }]" :aria-label="quickable(r) ? `${r.title}を済みにする` : `${r.title}を開く`" @click="quickCheck(r)">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
            </button>
            <button type="button" class="ht-nm" :aria-label="`${r.title}を開く`" @click="emit('openItem', r.ref)">
              <span class="ht-t1"><b>{{ r.title }}</b><i v-if="isNew(r)" class="ht-nw">新</i></span>
              <HomeRowSub :who="displayWho(r)" :memo="r.memo" :sub="rowSub(r)" />
            </button>
            <TaskClaimButton v-if="r.ref.type === 'task' || r.ref.type === 'progress'" :task="tasksById.get(r.ref.id)" @attention="locateHandoff" />
            <span class="ht-rt late">{{ r.tag?.label }}</span>
          </div>
        </details>
    <!-- 登録した直後: 品目が無いと何も始まらないので、最初の一歩だけを出す。品目が入れば消える -->
    <section v-if="firstRun" class="ht-first" aria-label="はじめに">
      <b>まず、品目を用意します</b>
      <small>今ある表を取り込むか、数えながらその場で登録できます。</small>
      <div class="ht-first-acts">
        <button type="button" class="pri" @click="emit('firstImport')">ファイルから取り込む<small>CSV・Excel・PDF</small></button>
        <button type="button" @click="emit('firstCount')">数えながら登録する<small>棚卸を始める</small></button>
      </div>
    </section>
        </div><!-- /.ht-list -->
    </section>
    <!-- ○ で済みにした直後の「元に戻す」 -->
    <div v-if="undoOf" class="ht-undo" role="status"><span>「{{ undoOf.title }}」済み</span><button type="button" @click="undoCheck">元に戻す</button></div>


    <!-- 業務を足す・カレンダー（以前は業務の画面の＋。ホームから直接・User 2026-12-06） -->
    <div class="ht-fabs">
      <HomeOrder v-if="page === 0" :solo="solo" :section="sectionOrder" :task="taskOrder" @choose="changeOrder" />
      <button type="button" class="ht-fab cal" aria-label="カレンダーを開く" @click="emit('openCalendar')"><LineIcon name="calendar" size="24" stroke="2.2" /></button>
      <button v-if="can('task.create') || personal?.ready" type="button" class="ht-fab add" aria-label="業務を追加" @click="addFromHome"><LineIcon name="plus" size="28" stroke="2.4" /></button>
    </div>
    </div><!-- /.p1 -->

    <!-- 2枚目: メニュー（最近の記録はやめた・User 2026-12-04）。業務・在庫もここから開く（下のタブはやめた・User決定 2026-11-28） -->
    <div class="ht-page p2" aria-label="メニュー">
    <HomeMenuGrid :tiles="shortcuts" :starting-kind="startingKind" @pick="onShortcut" />
    </div><!-- /.p2 -->
    </div><!-- /.ht-body -->

    <HomeSortSheet v-model="sheet" @go="k => emit('go', k)" />
  </div>
</template>

<style scoped src="./HomeTop.css"></style>
