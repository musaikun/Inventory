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
import HomeTaskCard from './HomeTaskCard.vue'
import HomeToday from './HomeToday.vue'
import HomeRoutines from './HomeRoutines.vue'
import {homeUpcoming} from '../services/homeUpcoming.js'
import { whoOf, type TodayRow } from '../services/homeToday.js'
import GroupTasks from './GroupTasks.vue'
import PersonalTasks from './PersonalTasks.vue'
import HomeBar from './HomeBar.vue'
import AppNewsCard from './AppNewsCard.vue'
import { useAppNews } from '../composables/useAppNews.js'
import { useItemNews } from '../composables/useItemNews.js'
import HomeDock from './HomeDock.vue'
import HomePanel from './HomePanel.vue'
import { useHomeKinds, type HomeKind, type KindCount } from '../composables/useHomeKinds.js'
import { homeRoutines } from '../composables/homeRoutines.js'
import { ref,  computed, watch, onMounted, onUnmounted } from 'vue'
import AppWordmark from './AppWordmark.vue'
import { isAssignedToMe, tasksOn, eventsOn, overdueTasks, carriedTasks, isMarkedByMe, progressTasks, newTasks, somedayTasks as _someday } from '../composables/useTasks.js'
import { checklistsForDay, carriedRoutines } from '../composables/useChecklists.js'
import { repeatKind } from '../services/checklistSchedule.js'
import { homeStatus, type HomeRow, type HomeEvent, type HomeRef } from '../services/homeStatus.js'
import { storeName, isAuthenticated, isAdmin, can, canSeeReport, staffNames, loadStaffNames } from '../composables/useAuth.js'
import { aliveTasks, isAutoTask, type Task } from '../composables/useTasks.js'
import { isMeId } from '../composables/useDeviceId.js'
import { attentionOf } from '../services/taskFlow.js'
import { useHistory } from '../composables/useHistory.js'
import { useWeather } from '../composables/useWeather.js'
import { localDateKey } from '../utils/localDate.js'
import { isRecord } from '../composables/configShape.js'
import { useSortSetup } from '../composables/useSortSetup.js'
import { useConfig } from '../composables/useConfig.js'
import { syncAutoTasks } from '../composables/useAutoTasks.js'
import { AUTO_ACT, autoKindOf } from '../services/autoTasks.js'
import { shopCode } from '../composables/storeShopCode.js'
import { aiTiles, SOON_TILES, openMenuExtra } from '../composables/aiMenu.js'
import HomeBackground from './HomeBackground.vue'
import HomeMenuGrid from './HomeMenuGrid.vue'
import HomeSortSheet from './HomeSortSheet.vue'
import { useRouteMigrate, migrateAsked } from '../composables/useRouteMigrate'
import { useHomePages } from '../composables/useHomePages'
import { useQuickCheck } from '../composables/useQuickCheck'
import { useHomeLoad } from '../composables/useHomeLoad'
import type { PersonalItem } from '../composables/usePersonalTasks.js'
import type { GroupItem } from '../composables/useGroupTasks.js'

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
onMounted(() => { loadStaffNames() })

// ── 日付（あいさつは出さない・User決定 2026-10-30）──
const now = new Date()
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const dateLabel = `${now.getMonth() + 1}/${now.getDate()}（${WEEK[now.getDay()]}）`

const { state: weatherState } = useWeather()
const groups=ref<InstanceType<typeof GroupTasks>|null>(null)
const notices = ref<InstanceType<typeof HomeBar> | null>(null)
const { news: appNews, confirm: confirmNews } = useAppNews()
const { news: itemNews, confirm: seenItems } = useItemNews()   // 品目の登録・変更（ほかの人の分）
const personal = ref<InstanceType<typeof PersonalTasks> | null>(null)
const { state: loadState, retry: reload } = useHomeLoad([personal, groups], () => { _tasksPulled.value = true })
const solo = computed(()=>staffNames.value.length===1 && staffNames.value[0]?.owner===true)
function addFromHome() {
  if (!can('task.create')) return personal.value?.open()
  const targets:RegistrationTargets={}
  if(personal.value?.ready) targets.personal=item=>personal.value?.save({op:'add',...item})??Promise.resolve(false)
  if(groups.value?.ready){
    targets.group=item=>groups.value?.save({op:'add',...item})??Promise.resolve(false)
    targets.groupRepeat=groups.value.repeats
  }
  if(notices.value?.ready) targets.notice=item=>notices.value?.save({op:'add',...item})??Promise.resolve(false)
  emit('add',targets)
}
// 最初の一歩は、その人ができるものだけ（取り込み＝データの更新・数える＝在庫管理）
const canImport = computed(() => can('item.admin')), canCount = computed(() => can('stock.start'))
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
// 種類は 期限超過／今日（本日の予定も）／ルーティン／進行中／これから／いつか。下のボタン（HomeDock）で1つ選び、その中身だけを出す（User 2026-12-31）
// 定期の表の名前・項目は外から来た値（無ければ空として渡す）
// 1回だけのチェック表だけ。繰り返すものはルーティンの欄（HomeRoutines）に出す（User 2026-12-24）
const _lists = computed(() => checklistsForDay(today).filter(d => repeatKind(d.cl) === 'none').map(d => ({ ...d, cl: { ...d.cl, name: d.cl.name ?? '', items: Array.isArray(d.cl.items) ? d.cl.items : undefined } })))
const all = computed(() => homeStatus({
  today, now: nowHm.value,
  tasks: todays.value, overdue: late.value, carry: carriedTasks(today),
  checklists: _lists.value, carried: carriedRoutines(today), progress: progressTasks.value, events: eventsOn(today),
  isDone,
}, 9999, 9999))
const _isAutoRow = (r: HomeRow) => r.ref?.type === 'task' && isAutoTask({ id: r.ref.id })
const homeList = ref<HTMLElement>()
async function locateHandoff(id:string) {
  await pick('alerts')
  const row = Array.from(homeList.value?.querySelectorAll<HTMLElement>('[data-handoff]') ?? []).find(b => b.dataset.handoff === id)
  if (!row) return
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  row.focus({preventScroll:true})
  row.scrollIntoView({block:'nearest',inline:'nearest',behavior:reduced ? 'instant' : 'smooth'})
  // 色はふわっと出して、少し止めて、ふわっと消す（揺らさない・User 2026-12-28）
  const off = 'rgba(255,237,200,0)', on = 'rgb(255,237,200)'
  const highlight = () => row.animate([{ background: off }, { background: on, offset: .25 }, { background: on, offset: .55 }, { background: off }], { duration: 1600, easing: 'ease-in-out' })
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
const dayHead = (d: string) => { const x = new Date(`${d}T00:00:00`); return `${d.slice(0, 4) === today.slice(0, 4) ? '' : `${x.getFullYear()}/`}${x.getMonth() + 1}/${x.getDate()}（${WEEK[x.getDay()]}）` }
const somedayTasks = computed(() => _someday.value.filter(t => !t.progress && !isAutoTask(t)))
const upcoming=computed(()=>homeUpcoming(aliveTasks.value,_nowDay.value))
const handoffs = computed(() => { const now = nowHm.value ? Date.now() : 0; return aliveTasks.value.flatMap(t => { const why = attentionOf(t, { admin: isAdmin.value, creator: isMeId(t.createdById), assigned: isAssignedToMe(t) }, now); return why ? [{ t, why }] : [] }) })
// 今日の区分の見出しの「!」（対応が要る）と「新」（まだ開いていない）
const alertIds = computed(() => new Set(handoffs.value.map(x => x.t.id))), newIds = computed(() => new Set(newTasks.value.map(t => t.id)))
const tasksById = computed(() => new Map(aliveTasks.value.map(t => [t.id,t])))
const mineIds = computed(()=>new Set(aliveTasks.value.filter(t=>isAssignedToMe(t)).map(t=>t.id)))
function displayWho(r:HomeRow) {
  if (solo.value) return ''
  if ('id' in r.ref && mineIds.value.has(r.ref.id)) return 'あなた'
  const t = 'id' in r.ref ? tasksById.value.get(r.ref.id) : undefined
  return t?.kind ? '' : r.who || (t?.assign === 'none' ? '担当未定' : '誰でも')
}
const status = computed(() => {
  const a = all.value
  // アプリが登録したやること（導線に入っていない品目・開きっぱなしなど）は、今日のやることに混ぜず「アプリから」の欄へ（User 2026-12-07）
  const app = a.rows.filter(_isAutoRow)
  const rest = a.rows.filter(x => !_isAutoRow(x))
  const rows = rest.filter(x => x.kind !== '進行中' && !x.past)
  return { ...a, rows, app, prog: rest.filter(x => x.kind === '進行中'), past: rest.filter(x => x.past) }
})
// 今日のタスク（分け方と並べ方は HomeToday・services/homeToday）。済んだものも数に入れる
const split = computed(() => staffNames.value.length > 1)   // 人が分かるまでと、一人の店では分けない
const _whoOf = (t: Task) => whoOf(t, { mine: isAssignedToMe(t), done: isDone(t), doneByMe: isMeId(t.doneById) })
const _listWho = (r: HomeRow) => { const cl: unknown = _lists.value.find(d => 'clId' in r.ref && d.cl.id === r.ref.clId)?.cl; return isRecord(cl) && cl.assign === 'person' && !isAssignedToMe(cl) ? 'others' : 'me' }
const isDone = (t: { id: string, assign?: string | null, doneAt?: unknown }) => (t.assign === 'all' ? isMarkedByMe(t) || !!t.doneAt : !!t.doneAt)
const todayRows = computed((): TodayRow[] => [
  ...status.value.rows.map((r): TodayRow => { const t = 'id' in r.ref ? tasksById.value.get(r.ref.id) : undefined; return { key: r.key, id: t?.id ?? r.key, src: 'shared', title: r.title, time: r.time, who: t ? _whoOf(t) : _listWho(r), late: r.tag?.k === 'late', done: false } }),
  ...todays.value.filter(t => !t.progress && isDone(t) && !t.closedAt && !isAutoTask(t)).map((t): TodayRow => ({ key: t.id, id: t.id, src: 'shared', title: t.text, time: t.dueTime || '', who: _whoOf(t), late: false, done: true })),
])
const rowOf = computed(() => new Map(status.value.rows.map(r => [r.key, r])))
const routines = computed(() => homeRoutines(_nowDay.value, nowHm.value))
const mineRows = computed(() => { const p = personal.value; return p?.ready ? p.items.filter(t => p.scheduled(t) && (!p.done(t) || t.repeat !== 'once' || t.day === p.today)).map(t => ({ t, done: p.done(t), sub: t.repeat !== 'once' || t.day !== p.today ? p.describe(t) : '' })) : [] })
// 終わった全員完了は、期限の日のうちだけ完了済みに残す（それ以降は業務管理の履歴）。繰り返しの過ぎた回は、済んでいなくても今日には持ち越さない
const teamRows = computed(() => (groups.value?.ready ? groups.value.items.filter(t => t.percent < 100 && !t.rule || t.day >= _nowDay.value) : []))
// 「新」: 他の人が足して、この端末でまだ開いていないもの（開くと消える・User 2026-12-06）
const isNew = (r: { ref: HomeRef }) => { const f = r.ref; return (f.type === 'task' || f.type === 'event' || f.type === 'progress') && newIds.value.has(f.id) }

// ── 2画面（本日の状況 / メニュー）。横に1画面ずつ止まる（D-066・2026-12-05。以前は上下 2026-11-28）→ useHomePages
const { page, pageProgress, goPage } = useHomePages(bodyEl)
// 種類ごとの残りと全部の数
const counts = (): Record<HomeKind, KindCount> => {
  const s = status.value, n = (x: number, late = false) => ({ left: x, total: x, late })
  const day = [...todayRows.value.map(r => r.done), ...mineRows.value.map(r => r.done), ...teamRows.value.map(t => t.percent === 100)], runs = routines.value
  return {
    past: n(s.past.length, true), prog: n(s.prog.length, s.prog.some(r => r.tag?.k === 'late')), future: n(upcoming.value.length), someday: n(somedayTasks.value.length),
    today: { left: day.filter(x => !x).length, total: day.length, extra: s.events.length, late: todayRows.value.some(r => r.late && !r.done) },
    routine: { left: runs.filter(r => !r.s.complete && !r.s.skipped).length, total: runs.length, late: runs.some(r => r.late) },
  }
}
const { picked, tiles, views, big, wide, setBig, onScroll, tapOutside, outside, slide, pick } = useHomeKinds({ counts, load: loadState, list: homeList, page })

const hmLabel = (t: unknown) => String(t || '').replace(/^0/, '')
// 行の2行目: 子タスクなど → 進行中の待ち・最後の経過（担当とメモの印は HomeRowSub）。今日の日付は右に出すので省く。イベントは期間・備考
const rowSub = (r: HomeRow) => [r.tag && r.time ? r.words || hmLabel(r.time) : '', r.left, r.kind !== '進行中' && !r.right.startsWith('本日') ? r.right : '', r.note].filter(Boolean).join(' ・ ')
const evSub = (e: HomeEvent) => [e.time ? hmLabel(e.time) + (e.endTime ? `〜${hmLabel(e.endTime)}` : '') : '終日', e.ends && !e.right.startsWith('本日') ? '本日まで' : '', e.right.startsWith('本日') ? '' : e.right, e.note].filter(Boolean).join(' ・ ')
// ○ でその場で済み・元に戻す（定期は開いて付ける。進行中は子タスクが残っていれば確かめる）→ useQuickCheck
const { quickable, quickCheck, undoOf, undoCheck, clearUndo, checkOther, doneKeys } = useQuickCheck(r => emit('openItem', r))
// 自分のみ・全員完了の✓。戻すときは、今の一覧から探し直す（版が変わっているため）
const checkMine = (t: PersonalItem) => checkOther(t.text, async () => !!await personal.value?.toggle(t),
  () => { const p = personal.value, x = p?.items.find(i => i.id === t.id); if (p && x && p.done(x)) void p.toggle(x) })
const checkTeam = (t: GroupItem) => checkOther(t.text, async () => !!await groups.value?.toggle(t),
  () => { const g = groups.value, x = g?.items.find(i => i.id === t.id); if (g && x?.mine?.done) void g.toggle(x) })
const startedSub = (r: HomeRow) => ('id' in r.ref && tasksById.value.get(r.ref.id)?.startedAt ? '作業中' : '')
// 業務の1行（HomeTaskCard）に渡すもの
const card = (r: HomeRow) => ({ r, quick: quickable(r), done: doneKeys.value.has(r.key), fresh: isNew(r), who: displayWho(r), sub: [startedSub(r), rowSub(r)].filter(Boolean).join(' ・ '), task: 'id' in r.ref ? tasksById.value.get(r.ref.id) : undefined })
const openMenu = (id: string) => emit('openItem', { type: 'menu', id })
const openId = (id: string) => { const t = tasksById.value.get(id); if (t) emit('openItem', { type: 'task', id }) }

// 承認待ち（参加申請のやることのうち、まだ決まっていないもの）
const joinWaiting = computed(() => aliveTasks.value.filter(t => t.kind === 'staff_join' && !t.doneAt).length)

// ── ショートカット ──
const { routeStats, openRoute } = useSortSetup()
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
  hasItems: !!_cfg.isCustom && _itemCount.value > 0, places: routeStats.value.places.length, missing: routeStats.value.missing, hide: hideCandidateCount.value,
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
// 見出しの分け方と並びは utils/homeTile の menuSections
const shortcuts = computed(() => [
  // 日々の業務（一覧・カレンダー）はホームから開く（User 2026-11-30）。まとめて管理するのは「業務管理」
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
  // 業務管理（繰り返し・業務の履歴と実施の表・削除済み）とチェック表（User 2026-12-24・モック docs/mocks/ux-01-home.html）
  { key: 'hub', label: '業務管理', d: ['M4 5h16v15H4z', 'M4 9h16M8 3v4M16 3v4', 'M8 14l2.5 2.5L16 12'] },
  { key: 'sheets', label: 'チェック表', d: ['M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17', 'M12 6h8M12 12h8M12 18h8'] },
  // 在庫の履歴（業務管理の「履歴」と同じ名前だったのを分けた・User 2026-12-24。棚卸・発注／入出庫／変更。業務の履歴は業務管理へ移した・2026-12-24。以前は済んだ業務も。業務は「これから」、履歴は「これまで」・User決定 2026-11-29）
  { key: 'history', label: '在庫の履歴', d: ['M3 12a9 9 0 1 0 3-6.7L3 8', 'M3 3v5h5', 'M12 7v5l3 2'] },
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
// アプリからのお知らせ: 押すと、詳細ではなく直す画面へ（User 2026-12-29）
const appKind = (r: HomeRow) => ('id' in r.ref ? autoKindOf(shopCode.value, r.ref.id) : null)
const appAct = (r: HomeRow) => { const k = appKind(r); return k ? AUTO_ACT[k] : '' }
function openApp(r: HomeRow) {
  const k = appKind(r)
  if (k === 'unrouted') openRoute({ unassigned: true })
  else if (k === 'hide') emit('go', 'hidden')
  else if (k === 'items') onShortcut('import')
  else if (k === 'route') onShortcut('sort')
  else if (k === 'stock' || k === 'stale') onShortcut('stock')
  else if (k === 'order') onShortcut('order')
  else emit('openItem', r.ref)
}
</script>

<template>
  <div class="ht" v-on="outside" @touchstart.passive="slide.start" @touchmove.passive="slide.move" @click.capture="tapOutside">
    <HomeBackground :covered="covered" />
    <!-- 上部は1行だけ（名前・店名・日付・天気・User決定 2026-11-28） -->
    <header class="ht-hd">
      <AppWordmark :size="20" />
      <span v-if="storeName" class="ht-store">{{ storeName }}</span>
      <span class="ht-when"><span>{{ dateLabel }}</span><span v-if="wx" class="ht-wx" :title="wx.text"><LineIcon :name="wx.icon" tone />{{ wx.short }}</span></span>
    </header>

    <!-- 2画面の切り替え。上のタブか、横に払う（D-066）。PC では2つを並べるので出さない -->
    <ModeTabs
      class="ht-modes" label="ホームの画面" :model-value="page === 1 ? 'menu' : 'today'" :progress="pageProgress"
      :tabs="[{ k: 'today', label: 'ホーム' }, { k: 'menu', label: 'メニュー' }]"
      @update:model-value="k => goPage(k === 'menu' ? 1 : 0)"
    />
    <!-- 上部は止めたまま、ここから下だけが横に動く（2画面・D-046・D-066） -->
    <div ref="bodyEl" class="ht-body" @touchstart.passive="edgeTouchStart" @touchend="edgeTouchEnd" @touchcancel="edgeTouchEnd">
    <!-- 1枚目: 本日の状況。全件を出し、中で下へスクロールする（User 2026-12-06） -->
    <div class="ht-page p1" aria-label="本日の状況">
    <!-- 本日の状況（以前の「今日のやること」と「店の今」を1枚に・User決定 2026-11-12・D-042）。
         選んだ種類の中身を線で区切って並べ、下へスクロールする（User 2026-12-31）。行を押すと詳細の画面 -->
    <section class="ht-today" aria-label="本日の状況">
        <div ref="homeList" class="ht-list" @scroll.passive="onScroll">
        <!-- お知らせ・要確認。お知らせの slot はアプリが自動で登録したやること（管理者だけ・済みにするだけ・User 2026-12-07） -->
        <HomeBar ref="notices" :extra="status.app.length + appNews.length + (itemNews ? 1 : 0)" :alerts="handoffs.length" :picked="picked" @pick="pick">
          <template #news>
            <AppNewsCard v-for="n in appNews" :key="n.id" :news="n" @confirm="confirmNews(n.id)" />
            <HomeTaskCard v-for="r in status.app" :key="r.key" v-bind="card(r)" plain :sub="appAct(r)" @check="quickCheck(r)" @open="openApp(r)" />
            <button v-if="itemNews" type="button" class="ht-card" @click="seenItems(); emit('go', 'changes')">
              <span class="ht-nm"><span class="ht-t1"><b>{{ itemNews.title }}</b></span><span class="ht-t2">{{ itemNews.sub }}</span></span><span class="ht-go" aria-hidden="true"><LineIcon name="right" /></span>
            </button>
          </template>
          <template #alerts>
            <button v-for="{ t, why } in handoffs" :key="t.id" :data-handoff="t.id" class="ht-card" type="button" @click="emit('openItem', {type:t.progress ? 'progress' : 'task', id:t.id})">
              <span class="ht-nm"><span class="ht-t1"><b>{{ t.text }}</b></span>
                <span class="ht-t2">{{ why }}</span>
              </span><span class="ht-go" aria-hidden="true"><LineIcon name="right" /></span>
            </button>
          </template>
        </HomeBar>
    <!-- 登録した直後: 品目が無いと何も始まらないので、最初の一歩だけを出す。品目が入れば消える -->
    <section v-if="firstRun && (canImport || canCount)" class="ht-first" aria-label="はじめに">
      <b>まず、品目を用意します</b>
      <small>{{ canImport && canCount ? '今ある表を取り込むか、数えながらその場で登録できます。' : canImport ? '今ある表を取り込めます。' : '数えながらその場で登録できます。' }}</small>
      <div class="ht-first-acts">
        <button v-if="canImport" type="button" class="pri" @click="emit('firstImport')">ファイルから取り込む<small>CSV・Excel・PDF</small></button>
        <button v-if="canCount" type="button" :class="{ pri: !canImport }" @click="emit('firstCount')">数えながら登録する<small>棚卸を始める</small></button>
      </div>
    </section>
        <GroupTasks ref="groups" />
        <PersonalTasks ref="personal" @copy="draft=>emit('copyPersonal',draft)" />
        <HomeToday
          :shared="todayRows" :row-of="rowOf" :mine="mineRows" :team="teamRows" :now="nowHm" :today="_nowDay" :split="split" :alerts="alertIds" :news="newIds"
          :busy="!!(personal?.busy || groups?.busy)" :error="personal?.saveError || groups?.saveError || ''" :load="loadState" :v="views.today" @retry="reload" @next="pick"
          @open-shared="openId" @toggle-mine="checkMine" @open-mine="t => personal?.open(t)" @toggle-team="checkTeam" @open-team="t => groups?.show(t)"
        >
          <template v-if="status.events.length" #top>
            <h3 class="ht-dayh">本日の予定</h3>
            <button v-for="e in status.events" :key="e.key" type="button" class="ht-card" :data-key="e.key" :aria-label="`${e.title}を開く`" @click="emit('openItem', e.ref)">
              <span class="ht-nm">
                <span class="ht-t1"><b>{{ e.title }}</b><i v-if="isNew(e)" class="ht-nw" role="img" aria-label="新しい予定"></i></span>
                <span class="ht-t2">{{ evSub(e) }}</span>
              </span><span class="ht-go" aria-hidden="true"><LineIcon name="right" /></span>
            </button>
            <h3 class="ht-dayh gap">タスク</h3>
          </template>
          <template #default="{ row: r }">
            <HomeTaskCard v-if="r" v-bind="card(r)" :right="r.tag ? r.tag.label : r.time ? r.words || hmLabel(r.time) : ''" :tone="r.tag?.k" @check="quickCheck(r)" @open="emit('openItem', r.ref)" @attention="locateHandoff" @menu="openMenu" />
          </template>
        </HomeToday>

        <HomePanel k="past" class="past" title="期限超過" :v="views.past" @next="pick">
          <HomeTaskCard v-for="r in status.past" :key="r.key" v-bind="card(r)" :right="r.tag?.label" tone="late" @check="quickCheck(r)" @open="emit('openItem', r.ref)" @attention="locateHandoff" @menu="openMenu" />
        </HomePanel>

        <!-- 進行中（何日かかけて進める業務）。○で済み（子タスクが残っていれば確かめる・User 2026-12-07） -->
        <HomePanel k="prog" class="pg" title="進行中" :v="views.prog" @next="pick">
          <HomeTaskCard v-for="r in status.prog" :key="r.key" v-bind="card(r)" bar :right="r.tag ? r.tag.label : r.right.replace(' 締め切り未定', '')" :tone="r.tag?.k || 'prog'" @check="quickCheck(r)" @open="emit('openItem', r.ref)" @attention="locateHandoff" @menu="openMenu" />
        </HomePanel>

        <HomeRoutines :rows="routines" :v="views.routine" @next="pick" @tick="clearUndo" @open="r => emit('openItem', r)" />

        <HomePanel k="future" class="future" title="これから" :v="views.future" @next="pick">
          <template v-for="(x, i) in upcoming" :key="x.id+x.date+x.kind">
            <div v-if="upcoming[i-1]?.date !== x.date" class="ht-dayh">{{ dayHead(x.date) }}</div>
            <button type="button" class="ht-card" @click="emit('openItem',{type:x.type,id:x.id})">
              <span class="ht-nm"><b>{{ x.title }}</b><span class="ht-t2">{{ [x.kind, x.words].filter(Boolean).join(' ・ ') }}</span></span><span class="ht-go" aria-hidden="true"><LineIcon name="right" /></span>
            </button>
          </template>
        </HomePanel>
        <!-- いつか: 日付を決めていない業務 -->
        <HomePanel k="someday" class="future" title="いつか" :v="views.someday" @next="pick">
          <button v-for="t in somedayTasks" :key="t.id" type="button" class="ht-card" @click="emit('openItem',{type:t.progress ? 'progress' : 'task',id:t.id})"><span class="ht-nm"><b>{{ t.text }}</b></span><span class="ht-go" aria-hidden="true"><LineIcon name="right" /></span></button>
        </HomePanel>
        </div><!-- /.ht-list -->
    </section>
    <!-- ○ で済みにした直後の「元に戻す」 -->
    <div v-if="undoOf" class="ht-undo" role="status"><span>「{{ undoOf.title }}」済み</span><button type="button" @click="undoCheck">元に戻す</button></div>

    <!-- 種類のボタン・カレンダー・追加（以前は右下に浮く＋。一覧に重なるので下へまとめた・User 2026-12-31） -->
    <HomeDock :tiles="tiles" :picked="picked" :big="big" :wide="wide" :can-add="can('task.create') || !!personal?.ready" @pick="pick" @size="setBig" @calendar="emit('openCalendar')" @add="addFromHome" />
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
