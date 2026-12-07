<script setup>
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
import { useLayerWhile } from '../composables/useEscapeKey.js'
import { readMenuOrder, writeMenuOrder, applyMenuOrder, moveKey } from '../utils/menuOrder.js'
import LineIcon from './LineIcon.vue'
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import AppWordmark from './AppWordmark.vue'
import { tasksOn, eventsOn, overdueTasks, carriedTasks, isMarkedByMe, pullTasks, progressTasks, isNewTask, toggleTask, canToggleTask, canProgress, finishProgress, reopenProgress } from '../composables/useTasks.js'
import { askConfirm } from '../composables/askConfirm.js'
import { checklistsForDay, pullChecklists, checklists, checklistRuns } from '../composables/useChecklists.js'
import { routineCells, repeatLabel } from '../services/checklistSchedule.js'
import { homeStatus } from '../services/homeStatus.js'
import { storeName, isAuthenticated, isAdmin, can, canSeeReport } from '../composables/useAuth.js'
import { aliveTasks, isAutoTask } from '../composables/useTasks.js'
import { useHistory } from '../composables/useHistory.js'
import { useWeather } from '../composables/useWeather.js'
import { ringColors, seasonMotifs, DEFAULT_RING } from '../services/seasonBg.js'
import { seasonBgOn } from '../composables/useSeasonBg.js'
import { localDateKey } from '../utils/localDate.js'
import { useSortSetup } from '../composables/useSortSetup.js'
import { useConfig } from '../composables/useConfig.js'
import { syncAutoTasks } from '../composables/useAutoTasks.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

const props = defineProps({
  activeSession:      { type: Object, default: null },
  activeOrderSession: { type: Object, default: null },
  orderDeadline:      { type: String, default: '' },   // 今日が発注日なら締切（'' は発注日でない）
  isOrderDay:         { type: Boolean, default: false },
  reorderCount:       { type: Number, default: 0 },
  startingKind:       { type: String, default: null },
  live:               { type: Object, default: null },   // 棚卸のルームの状態（このセッションのときだけ）。人がいれば「進行中」
  liveOrder:          { type: Object, default: null },
  // 品目がまだ1つも無い店（登録した直後）。最初の一歩をホームに出す（User 2026-11-13）
  firstRun:           { type: Boolean, default: false },
  // 業務・在庫などがホームの上に重なっているとき（背景の動きを止める）
  covered:            { type: Boolean, default: false },
})
const emit = defineEmits(['go', 'stock', 'order', 'resume', 'add', 'openCalendar', 'openItem', 'firstImport', 'firstCount'])

// サーバーの一覧を取り込めたら、はじめにやること・導線に入っていない品目を自動で登録する（User決定 2026-11-29・useAutoTasks）
const _tasksPulled = ref(false)
onMounted(() => { pullTasks().then(ok => { if (ok) _tasksPulled.value = true }); pullChecklists() })

// ── 日付（あいさつは出さない・User決定 2026-10-30）──
const now = new Date()
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const dateLabel = `${now.getMonth() + 1}/${now.getDate()}（${WEEK[now.getDay()]}）`

const { state: weatherState } = useWeather()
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
let _nowTimer = null
onMounted(() => { _nowTimer = setInterval(_tickNow, 60_000) })
onUnmounted(() => clearInterval(_nowTimer))

// ── 背景の月ごとの色とモチーフ（User決定 2026-11-28）。南半球・季節の無い地域は天気の位置（緯度）で決める ──
const _lat = computed(() => (typeof weatherState.loc?.lat === 'number' ? weatherState.loc.lat : null))
const bgRing = computed(() => (seasonBgOn.value ? ringColors(today, _lat.value) : DEFAULT_RING))
const _reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const motifs = computed(() => (seasonBgOn.value && !_reduceMotion ? seasonMotifs(today, _lat.value) : []))

// ── 背景の動きを止めるとき: 上に画面が重なっている・アプリが裏にある・1分さわらない（電池のため・User決定 2026-11-28）──
const IDLE_MS = 60_000
const idle = ref(false)
const hidden = ref(typeof document !== 'undefined' && document.visibilityState === 'hidden')
const bgPaused = computed(() => props.covered || idle.value || hidden.value)
let _idleT = null
function _wake() { idle.value = false; clearTimeout(_idleT); _idleT = setTimeout(() => { idle.value = true }, IDLE_MS) }
function _onVis() { hidden.value = document.visibilityState === 'hidden'; if (!hidden.value) _wake() }
const _WAKE_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart']
onMounted(() => {
  _wake()
  for (const ev of _WAKE_EVENTS) document.addEventListener(ev, _wake, { passive: true })
  document.addEventListener('visibilitychange', _onVis)
})
onUnmounted(() => {
  clearTimeout(_idleT)
  for (const ev of _WAKE_EVENTS) document.removeEventListener(ev, _wake)
  document.removeEventListener('visibilitychange', _onVis)
})

// ── 背景はスクロールや画面の切り替えでは動かさない（操作とは関係なく、ゆっくり動くだけ・User 2026-11-28）
const bodyEl = ref(null)
// 本日の状況: 欄を4つに分け、1件ずつカードで全部並べる（下へスクロールして見る・「ほか n件」はやめた・User 2026-12-06）
//   イベント／今日のやること（本日まで・定期を含む）／進行中／過ぎたタスク（期限を過ぎて済んでいないもの）
const all = computed(() => homeStatus({
  today, now: nowHm.value,
  tasks: todays.value, overdue: late.value, carry: carriedTasks(today),
  checklists: checklistsForDay(today), progress: progressTasks.value, events: eventsOn(today),
  isDone: t => (t.assign === 'all' ? isMarkedByMe(t) || !!t.doneAt : !!t.doneAt),
}, 9999, 9999))
const _isAutoRow = r => r.ref?.type === 'task' && isAutoTask({ id: r.ref.id })
const status = computed(() => {
  const a = all.value
  // アプリが登録したやること（導線に入っていない品目・開きっぱなしなど）は、今日のやることに混ぜず「アプリから」の欄へ（User 2026-12-07）
  const app = a.rows.filter(_isAutoRow)
  const rest = a.rows.filter(x => !_isAutoRow(x))
  const rows = rest.filter(x => x.kind !== '進行中' && !x.past)
  return { ...a, rows, app, prog: rest.filter(x => x.kind === '進行中'), past: rest.filter(x => x.past), todayCount: rows.length }
})
// ルーティン（毎日・毎週・毎月）の実施の表。1マス＝予定の1回分（毎日も毎月25日も同じ見え方）。ルーティンがあるときだけ出す（User 2026-12-07）
const ROUTINE_CELLS = 14
const routines = computed(() => checklists.value
  .filter(cl => !cl.paused && ['daily', 'weekly', 'monthly'].includes(cl.repeat))
  .map(cl => {
    const cells = routineCells(cl, checklistRuns.value, { today, n: ROUTINE_CELLS })
    const past = cells.filter(c => c.status !== 'open')
    return { cl, cells, label: repeatLabel(cl), done: past.filter(c => c.status === 'done').length, total: past.length }
  })
  .filter(r => r.cells.length))
const CELL_LABEL = { done: '済み', partial: '途中', none: '手つかず', open: 'まだ' }
const routineAria = r => `${r.cl.name}（${r.label}）直近${r.total}回のうち${r.done}回済み`
function openRoutine(r) {
  const last = r.cells[r.cells.length - 1]
  emit('openItem', { type: 'list', clId: r.cl.id, slot: last?.slot || '', date: last?.date })
}
// 「新」: 他の人が足して、この端末でまだ開いていないもの（開くと消える・User 2026-12-06）
const isNew = r => (r.ref?.type === 'task' || r.ref?.type === 'event' || r.ref?.type === 'progress') && isNewTask(aliveTasks.value.find(t => t.id === r.ref.id))

// ── 2画面（本日の状況 / メニュー）。横に1画面ずつ止まる（D-066・2026-12-05。以前は上下 2026-11-28）──
const page = ref(0)
function _savedPage() { try { return localStorage.getItem(STORAGE_KEYS.homePage) === '1' ? 1 : 0 } catch (_) { return 0 } }
function goPage(i, smooth = true) {
  const el = bodyEl.value
  if (!el) return
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  if (typeof el.scrollTo === 'function') el.scrollTo({ left: i * el.clientWidth, behavior: smooth && !still ? 'smooth' : 'auto' })
  else el.scrollLeft = i * el.clientWidth
}
// 払っている途中の位置（タブの線が指についてくる）。止まったら null
const pageProgress = ref(null)
let _ppT = null
function _onPage() {
  const el = bodyEl.value
  if (!el || !el.clientWidth) return
  pageProgress.value = el.scrollLeft / el.clientWidth
  clearTimeout(_ppT); _ppT = setTimeout(() => { pageProgress.value = null }, 90)
  const i = Math.round(el.scrollLeft / el.clientWidth) ? 1 : 0
  if (i !== page.value) { page.value = i; try { localStorage.setItem(STORAGE_KEYS.homePage, String(i)) } catch (_) { /* 覚えられなくても動く */ } }
}
let _ro = null
onMounted(() => {
  const el = bodyEl.value
  if (!el) return
  if (typeof ResizeObserver === 'function') { _ro = new ResizeObserver(() => { goPage(page.value, false) }); _ro.observe(el) }
  el.addEventListener('scroll', _onPage, { passive: true })
  const p = _savedPage()
  if (p) { page.value = p; requestAnimationFrame?.(() => goPage(p, false)) }
})
onUnmounted(() => { _ro?.disconnect(); clearTimeout(_ppT); bodyEl.value?.removeEventListener('scroll', _onPage) })

const BAR_PCT = x => `${Math.round(x * 100)}%`

const hmLabel = t => String(t || '').replace(/^0/, '')
// 行の2行目: 担当・子タスクなど → 備考（進行中は待っているもの・最後の経過）。今日のやることは日付（本日・時刻）は右に出すので省く
const rowSub = r => [r.tag && r.time ? hmLabel(r.time) : '', r.left, r.kind !== '進行中' && !r.right.startsWith('本日') ? r.right : '', r.note].filter(Boolean).join(' ・ ')
// イベントの2行目: 何日かにわたるときはその期間、備考
const evSub = e => [e.right.startsWith('本日') ? '' : e.right, e.note].filter(Boolean).join(' ・ ')
// 今の時刻の線を入れる位置（その行の前）。時刻つきの行が今より後に無ければ出さない
const nowIdx = computed(() => status.value.rows.findIndex(r => !r.tag && r.time && r.time >= nowHm.value))
// ○ でその場で済みにできるのは、ふつうのやること（自分が付けられるもの）だけ。定期・進行中は開いて付ける
const _taskOf = r => (r.ref?.type === 'task' || r.ref?.type === 'progress' ? aliveTasks.value.find(t => t.id === r.ref.id) : null)
const _isProg = r => r.ref?.type === 'progress'
// 進行中も ○ で済みにできる（子タスク＝手順が残っていれば確かめる・User 2026-12-07）
const quickable = r => { const t = _taskOf(r); return !!t && (_isProg(r) ? canProgress(t) : canToggleTask(t)) }
const undoOf = ref(null)   // { id, title, prog }
let _undoT = null
// ○を押したら、その場で✓が弾み、カードが緑に光ってから消える（済んだ感・User 2026-12-06）。音は toggleTask・finishProgress が鳴らす
const doneKey = ref('')
let _doneT = null
async function quickCheck(r) {
  const t = _taskOf(r)
  if (!t || !quickable(r)) { emit('openItem', r.ref); return }
  if (doneKey.value) return
  const prog = _isProg(r)
  if (prog) {
    const left = (t.steps ?? []).filter(x => !x.done).length
    if (left && !await askConfirm({ title: '子タスクが終わっていません', body: `「${t.text}」の子タスクが ${left}件 残っています。このまま済みにしますか？`, ok: '済みにする' })) return
  }
  doneKey.value = r.key
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const go = () => {
    doneKey.value = ''
    if (!(prog ? finishProgress(t.id) : toggleTask(t.id))) return
    undoOf.value = { id: t.id, title: r.title, prog }
    clearTimeout(_undoT); _undoT = setTimeout(() => { undoOf.value = null }, 4000)
  }
  if (reduce || import.meta.env.MODE === 'test') go()
  else _doneT = setTimeout(go, 520)
}
onUnmounted(() => clearTimeout(_doneT))
function undoCheck() {
  const u = undoOf.value
  undoOf.value = null; clearTimeout(_undoT)
  const t = u && aliveTasks.value.find(x => x.id === u.id)
  if (!t) return
  if (u.prog) reopenProgress(t.id)
  else if (canToggleTask(t)) toggleTask(t.id)
}
onUnmounted(() => clearTimeout(_undoT))

// 承認待ち（参加申請のやることのうち、まだ決まっていないもの）
const joinWaiting = computed(() => aliveTasks.value.filter(t => t.kind === 'staff_join' && !t.doneAt).length)

// ── ショートカット ──
const { axesProgress, freeSlot, openSortAxis, addSortAxis, routeStats, openRoute } = useSortSetup()
const { moveAxisToRoute, config: _cfg, itemCount: _itemCount } = useConfig()
// 前の日に始めて終えていない棚卸・発注（開きっぱなし）も自動のやることに（User 2026-12-06）
const _stale = sess => {
  if (!sess?.id || !sess.startedAt) return null
  const day = localDateKey(new Date(sess.startedAt))
  return day < _nowDay.value ? { id: String(sess.id), day } : null
}
// 最後に完了した棚卸の日（「棚卸が1か月以上ありません」に使う・User 2026-12-07）
const { getSnapshots } = useHistory()
const _lastStock = computed(() => getSnapshots()[0]?.date || null)
const _autoState = computed(() => ({
  hasItems: !!_cfg.isCustom && _itemCount.value > 0, places: routeStats.value.places.length, missing: routeStats.value.missing,
  staleStock: _stale(props.activeSession), staleOrder: _stale(props.activeOrderSession), day: _nowDay.value, lastStock: _lastStock.value,
}))
watch([_tasksPulled, () => JSON.stringify(_autoState.value)], () => { if (_tasksPulled.value) syncAutoTasks(_autoState.value) })
// 品目リスト整理 = 棚卸の導線（店に1つ）と、品目並び替え（仕入先など2つまで）の2つに分ける（User決定 2026-10-30）
const hasRoute = computed(() => routeStats.value.places.length > 0)
const routeLabel = computed(() => {
  const p = routeStats.value.places
  return p.length > 3 ? `${p.slice(0, 3).join(' → ')} → …（${p.length}か所）` : p.join(' → ')
})
// 今の並び替えに「保管場所」のような分け方があれば、導線へ移すか1回だけ訊く（この端末で）
const PLACE_RE = /保管|場所|棚|ロケーション|置き場|location/i
const migrateFrom = computed(() => (hasRoute.value ? null : axesProgress.value.find(a => PLACE_RE.test(a.name)) || null))
const _asked = () => { try { return localStorage.getItem(STORAGE_KEYS.routeMigrateAsked) === '1' } catch (_) { return true } }
const _markAsked = () => { try { localStorage.setItem(STORAGE_KEYS.routeMigrateAsked, '1') } catch (_) {} }
function answerMigrate(move) {
  if (move && migrateFrom.value) moveAxisToRoute(migrateFrom.value.idx)
  _markAsked()
  sheet.value = 'sort'
}
const { hideCandidateCount } = useConfig()
const hiddenCount = computed(() => (_cfg.hiddenItems ?? []).length)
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
function pickSheet(fn) { sheet.value = ''; fn() }
const sheetTitle = computed(() => ({ sort: '品目整理', cls: '並びを作成', migrate: '導線にしますか？' })[sheet.value] || '')
// 端末の戻るで閉じる（積み忘れると終了の確認が出た・User報告 2026-12-05）
useLayerWhile(() => sheet.value, () => { sheet.value = '' })
const newAxis = ref('')   // 分類がまだ無いときの名前の入力
function addFirstAxis() {
  const n = newAxis.value.trim()
  if (n) pickSheet(() => addSortAxis(n))
}
// 始まっている棚卸・発注: だれかがルームに入っていれば進行中、いなければ中断中
const _inRoom = room => (room?.participants?.length ?? 0) > 0
const stockLive = computed(() => !!props.activeSession && _inRoom(props.live))
const orderLive = computed(() => !!props.activeOrderSession && _inRoom(props.liveOrder))
const _runBadge = (live, kind) => ({ text: live ? '数えています' : '中断中', kind: live ? `${kind} live` : kind })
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
  // 仮のメニュー（User 2026-11-30）。まだ押せない。グレーで「準備中」
  { key: 'linebot', label: 'LINE bot', soon: true, d: ['M21 11.5c0 4.1-4 7.5-9 7.5-1 0-2-.1-2.9-.4L4 20l1.3-3.5C3.9 15.2 3 13.4 3 11.5 3 7.4 7 4 12 4s9 3.4 9 7.5z'] },
  { key: 'haccp', label: 'HACCP', soon: true, d: ['M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z', 'M8.5 12l2.5 2.5 4.5-5'] },
])
// ── メニューの並べ替え（端末ごと・アイコンを長押しで始めて、押さえたまま動かす・User 2026-12-07）──
const menuOrder = ref(readMenuOrder())
const arranging = ref(false)
const arrangeKeys = ref([])
const dragKey = ref('')
const shownShortcuts = computed(() => applyMenuOrder(shortcuts.value, arranging.value ? arrangeKeys.value : menuOrder.value))
let _lpT = null, _lpX = 0, _lpY = 0, _lpFired = false
function scDown(e, sc) {
  if (arranging.value) { dragKey.value = sc.key; try { e.currentTarget.releasePointerCapture?.(e.pointerId) } catch (_) { /* 受けない端末 */ } return }
  _lpFired = false; _lpX = e.clientX; _lpY = e.clientY
  clearTimeout(_lpT)
  _lpT = setTimeout(() => { _lpT = null; _lpFired = true; startArrange(); dragKey.value = sc.key; navigator.vibrate?.(12) }, 550)
}
function scMove(e) {
  if (_lpT && Math.hypot(e.clientX - _lpX, e.clientY - _lpY) > 8) { clearTimeout(_lpT); _lpT = null }
  if (!arranging.value || !dragKey.value) return
  const k = document.elementFromPoint?.(e.clientX, e.clientY)?.closest?.('.ht-sc')?.dataset?.key
  if (k && k !== dragKey.value) arrangeKeys.value = moveKey(arrangeKeys.value, dragKey.value, k)
}
function scUp() { clearTimeout(_lpT); _lpT = null; dragKey.value = '' }
function scClick(sc) {
  if (_lpFired) { _lpFired = false; return }   // 長押しで並べ替えを始めた指は、開かない
  if (arranging.value) return
  onShortcut(sc.key)
}
function startArrange() { arrangeKeys.value = shownShortcuts.value.map(x => x.key); arranging.value = true }
function finishArrange() {
  const def = shortcuts.value.map(x => x.key)
  const keys = [...arrangeKeys.value]
  menuOrder.value = keys.join() === def.join() ? [] : keys
  writeMenuOrder(menuOrder.value)
  arranging.value = false; dragKey.value = ''; _lpFired = false
}
function resetArrange() { arrangeKeys.value = shortcuts.value.map(x => x.key) }
useLayerWhile(() => arranging.value, finishArrange)
onUnmounted(() => clearTimeout(_lpT))

function onShortcut(k) {
  // 分類がまだ1つも無ければ、並び方の説明と名前の入力を出す（User決定 2026-10-28）
  if (k === 'sort') { newAxis.value = ''; sheet.value = can('sort') && migrateFrom.value && !_asked() ? 'migrate' : 'sort'; return }
  if (k === 'stock') { props.activeSession ? emit('resume', props.activeSession) : emit('stock'); return }
  if (k === 'order') { props.activeOrderSession ? emit('resume', props.activeOrderSession) : emit('order'); return }
  emit('go', k)
}
const gid = `ht-${Math.random().toString(36).slice(2, 8)}`
</script>

<template>
  <div class="ht">
    <!-- ホーム全体の背景: アプリの輪が2本、別々の速さ（23秒・31秒）でほんの少し傾きを変える。
         全部を一緒に動かすとチープに見えたので、動くのは2本の輪の傾きだけ（User決定 2026-11-28・モック https://claude.ai/artifact/CddkWTeBkdbVjFoVm1y6td の「2 重なる輪」を全体に）。
         動かすのは HTML 要素の transform だけ（GPU で動く）。業務・在庫などが上に重なっている間・裏にあるとき・1分さわらないときは止める（bgPaused） -->
    <div :class="['ht-bg', { paused: bgPaused }]" aria-hidden="true">
      <svg width="0" height="0" class="ht-defs"><defs>
        <!-- 背景の輪の色は月ごと -->
        <linearGradient :id="`${gid}-bg`" x1="0" y1="0" x2="1" y2="0"><stop offset="0" :stop-color="bgRing[0]" /><stop offset=".55" :stop-color="bgRing[1]" /><stop offset="1" :stop-color="bgRing[2]" /></linearGradient>
      </defs></svg>
      <div class="ht-artw">
        <div class="ht-stage">
          <div class="ht-lay l1">
            <svg viewBox="0 0 380 291"><ellipse class="ht-rl soft" cx="190" cy="152" rx="152" ry="73.5" transform="rotate(-18 190 152)" :stroke="`url(#${gid}-bg)`" /><ellipse class="ht-rl" cx="190" cy="152" rx="152" ry="73.5" transform="rotate(-18 190 152)" :stroke="`url(#${gid}-bg)`" /></svg>
          </div>
          <div class="ht-lay l2">
            <svg viewBox="0 0 380 291"><ellipse class="ht-rl" cx="190" cy="152" rx="152" ry="73.5" transform="rotate(-18 190 152)" :stroke="`url(#${gid}-bg)`" /></svg>
          </div>
        </div>
      </div>
      <!-- 月のモチーフ（雪・梅・桜・雨・花火・紅葉など）。1つずつ別の速さ・向きで動く（services/seasonBg.js） -->
      <div v-if="motifs.length" class="ht-mot">
        <i v-for="(p, i) in motifs" :key="i" :class="['ht-p', p.cls]" :style="p.style">
          <svg v-if="p.svg" :width="p.w" :height="p.h" :viewBox="p.vb" :style="{ stroke: p.col }" v-html="p.svg"></svg>
        </i>
      </div>
    </div>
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
        <div class="ht-list">
        <section v-if="status.events.length" class="ht-box ev" aria-label="イベント">
          <header class="ht-bxh"><b>イベント</b><span>{{ status.eventCount }}</span></header>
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

        <section class="ht-box td" aria-label="今日のやること">
          <header class="ht-bxh"><b>今日のやること</b><span>{{ status.todayCount }}</span></header>
          <template v-for="(r, i) in status.rows" :key="r.key">
            <div v-if="i === nowIdx" class="ht-now" aria-hidden="true">{{ nowHm }}</div>
            <div :class="['ht-card', { done: doneKey === r.key }]" :data-key="r.key">
              <button type="button" :class="['ht-ck', { open: !quickable(r) }]" :aria-label="quickable(r) ? `${r.title}を済みにする` : `${r.title}を開く`" @click="quickCheck(r)">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
              </button>
              <button type="button" class="ht-nm" :aria-label="`${r.title}を開く`" @click="emit('openItem', r.ref)">
                <span class="ht-t1"><b>{{ r.title }}</b><em v-if="r.kind" class="ht-kd">{{ r.kind }}</em><i v-if="isNew(r)" class="ht-nw">新</i></span>
                <span v-if="rowSub(r)" class="ht-t2">{{ rowSub(r) }}</span>
              </button>
              <span :class="['ht-rt', r.tag?.k]">{{ r.tag ? r.tag.label : r.time ? hmLabel(r.time) : '' }}</span>
            </div>
          </template>
          <span v-if="!status.rows.length" class="ht-none">今日のやることはありません</span>
        </section>

        <!-- 進行中（何日かかけて進める業務）。○で済み（子タスクが残っていれば確かめる・User 2026-12-07） -->
        <section v-if="status.prog.length" class="ht-box pg" aria-label="進行中">
          <header class="ht-bxh"><b>進行中</b><span>{{ status.progressCount }}</span></header>
          <div v-for="r in status.prog" :key="r.key" :class="['ht-card', { done: doneKey === r.key }]" :data-key="r.key">
            <button type="button" :class="['ht-ck', { open: !quickable(r) }]" :aria-label="quickable(r) ? `${r.title}を済みにする` : `${r.title}を開く`" @click="quickCheck(r)">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
            </button>
            <button type="button" class="ht-nm" :aria-label="`${r.title}を開く`" @click="emit('openItem', r.ref)">
              <span class="ht-t1"><b>{{ r.title }}</b><i v-if="isNew(r)" class="ht-nw">新</i></span>
              <span class="ht-bar"><i :style="{ width: BAR_PCT(r.pct) }"></i><s v-if="r.plan != null" :style="{ left: BAR_PCT(r.plan) }"></s></span>
              <span v-if="rowSub(r)" class="ht-t2">{{ rowSub(r) }}</span>
            </button>
            <span :class="['ht-rt', r.tag?.k || 'prog']">{{ r.tag ? r.tag.label : r.right.replace(' 締め切り未定', '') }}</span>
          </div>
        </section>

        <!-- ルーティンの実施の表（1マス＝1回分・左が古い・ルーティンがあるときだけ・User 2026-12-07） -->
        <section v-if="routines.length" class="ht-box rt" aria-label="ルーティン">
          <header class="ht-bxh"><b>ルーティン</b><span>直近{{ ROUTINE_CELLS }}回</span></header>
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

        <!-- アプリから: アプリが自動で登録したやること（管理者だけ・済みにするだけ・User 2026-12-07） -->
        <section v-if="status.app.length" class="ht-box ap" aria-label="アプリから">
          <header class="ht-bxh"><b>アプリから</b><span>{{ status.app.length }}</span></header>
          <div v-for="r in status.app" :key="r.key" :class="['ht-card', { done: doneKey === r.key }]" :data-key="r.key">
            <button type="button" :class="['ht-ck', { open: !quickable(r) }]" :aria-label="quickable(r) ? `${r.title}を済みにする` : `${r.title}を開く`" @click="quickCheck(r)">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
            </button>
            <button type="button" class="ht-nm" :aria-label="`${r.title}を開く`" @click="emit('openItem', r.ref)">
              <span class="ht-t1"><b>{{ r.title }}</b></span>
            </button>
          </div>
        </section>

        <!-- 過ぎたタスク: 期限を過ぎて、まだ済んでいないもの（User 2026-12-06） -->
        <section v-if="status.past.length" class="ht-box ps" aria-label="過ぎたタスク">
          <header class="ht-bxh"><b>過ぎたタスク</b><span>{{ status.past.length }}</span></header>
          <div v-for="r in status.past" :key="r.key" :class="['ht-card', { done: doneKey === r.key }]" :data-key="r.key">
            <button type="button" :class="['ht-ck', { open: !quickable(r) }]" :aria-label="quickable(r) ? `${r.title}を済みにする` : `${r.title}を開く`" @click="quickCheck(r)">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
            </button>
            <button type="button" class="ht-nm" :aria-label="`${r.title}を開く`" @click="emit('openItem', r.ref)">
              <span class="ht-t1"><b>{{ r.title }}</b><i v-if="isNew(r)" class="ht-nw">新</i></span>
              <span v-if="rowSub(r)" class="ht-t2">{{ rowSub(r) }}</span>
            </button>
            <span class="ht-rt late">{{ r.tag?.label }}</span>
          </div>
        </section>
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
      <button type="button" class="ht-fab cal" aria-label="カレンダーを開く" @click="emit('openCalendar')"><LineIcon name="calendar" size="24" stroke="2.2" /></button>
      <button v-if="can('task.create')" type="button" class="ht-fab add" aria-label="業務を追加" @click="emit('add')"><LineIcon name="plus" size="28" stroke="2.4" /></button>
    </div>
    </div><!-- /.p1 -->

    <!-- 2枚目: メニュー（最近の記録はやめた・User 2026-12-04）。業務・在庫もここから開く（下のタブはやめた・User決定 2026-11-28） -->
    <div class="ht-page p2" aria-label="メニュー">
    <div v-if="arranging" class="ht-arr" role="status">
      <span>押さえたまま動かして並べ替え</span>
      <button type="button" @click="resetArrange">初めの並び</button>
      <button type="button" class="ok" @click="finishArrange">完了</button>
    </div>
    <TransitionGroup tag="div" name="ht-mv" :class="['ht-grid', { arranging }]">
      <button
        v-for="s in shownShortcuts" :key="s.key" type="button" :data-key="s.key" :class="['ht-sc', { hot: s.hot, ord: s.ord, run: s.run, live: s.live, soon: s.soon, dragging: dragKey === s.key }]"
        :aria-label="s.run ? `${s.label}（${s.badge.text}）を続ける` : s.soon ? `${s.label}（準備中）` : s.lock ? `${s.label}（棚卸の最中は在庫を直せません）` : undefined"
        :disabled="!arranging && (s.soon || (s.key === 'stock' && startingKind === 'stock') || (s.key === 'order' && startingKind === 'order'))"
        @click="scClick(s)" @pointerdown="scDown($event, s)" @pointermove="scMove" @pointerup="scUp" @pointercancel="scUp" @contextmenu.prevent
      >
        <span v-if="s.badge" :class="['ht-bd', s.badge.kind]">{{ s.badge.text }}</span>
        <span v-else-if="s.badges?.length" class="ht-bds"><span v-for="b in s.badges" :key="b.text" :class="['ht-bd', b.kind]">{{ b.text }}</span></span>
        <span class="ht-ic" aria-hidden="true">
          <template v-if="s.live"><i class="ht-halo"></i><i class="ht-spin"></i></template>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path v-for="d in s.d" :key="d" :d="d" /></svg>
          <i v-if="s.lock" class="ht-lock"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg></i>
        </span>
        <b>{{ s.label }}</b>
        <span v-if="s.soon" class="ht-soon">準備中</span>
      </button>
    </TransitionGroup>
    <p v-if="!arranging" class="ht-arr-tip">アイコンを長押しすると並べ替えられます</p>
    </div><!-- /.p2 -->
    </div><!-- /.ht-body -->

    <Teleport to="body">
      <div v-if="sheet" class="ht-sh-bg pt-fade" @click.self="sheet = ''">
        <section class="ht-sh pt-sheet" :aria-label="sheetTitle">
          <div class="ht-sh-h">
            <button v-if="sheet === 'cls'" type="button" class="ht-sh-back" aria-label="戻る" @click="sheet = 'sort'">‹</button>
            <b>{{ sheetTitle }}</b><button type="button" aria-label="閉じる" @click="sheet = ''">✕</button>
          </div>
          <template v-if="sheet === 'migrate'">
            <p class="ht-sh-ex">
              これからは、棚卸で歩く順番は<b>導線</b>、仕入先などのまとまりは<b>分ける</b>で作ります。<br>
              今の並び替え「{{ migrateFrom?.name }}」は、棚卸で歩く順番ですか？
            </p>
            <button type="button" class="ht-sh-b route" @click="answerMigrate(true)"><b>導線にする</b><small>場所・分け方・並び順はそのまま移ります</small></button>
            <button type="button" class="ht-sh-b" @click="answerMigrate(false)"><b>並び替えのまま</b><small>導線は別に作ります</small></button>
          </template>
          <template v-else-if="sheet === 'sort'">
            <template v-if="can('sort')">
            <button type="button" class="ht-sh-b route" @click="pickSheet(() => openRoute())">
              <b><LineIcon name="route" /> 導線作成</b>
              <small v-if="hasRoute">{{ routeLabel }}</small>
              <small v-else>棚卸で歩く順番。場所ごとに品目を入れ、その順で数えます</small>
              <span v-if="hasRoute" class="ht-sh-bar" aria-hidden="true"><span :style="{ width: (routeStats.total ? routeStats.done / routeStats.total * 100 : 0) + '%' }"></span></span>
              <small v-if="hasRoute && routeStats.more" class="more">2か所以上の途中 {{ routeStats.more }}品目</small>
            </button>
            <button v-if="hasRoute && routeStats.missing" type="button" class="ht-sh-alert" @click="pickSheet(() => openRoute({ unassigned: true }))">
              導線に入っていない品目 {{ routeStats.missing }}<span>入れる ›</span>
            </button>
            <button type="button" class="ht-sh-b" @click="sheet = 'cls'">
              <b>⇅ 並びを作成</b>
              <small v-if="axesProgress.length">{{ axesProgress.map(a => `${a.name} ${a.assigned} / ${a.total}`).join(' ・ ') }}</small>
              <small v-else>仕入先・用途などでまとめて並べます</small>
            </button>
            </template>
            <button type="button" class="ht-sh-b" @click="pickSheet(() => emit('go', 'hidden'))">
              <b>非表示</b>
              <small>候補 {{ hideCandidateCount }} ・ 非表示中 {{ hiddenCount }}</small>
            </button>
          </template>
          <form v-else-if="sheet === 'cls' && !axesProgress.length" class="ht-sh-new" @submit.prevent="addFirstAxis">
            <p class="ht-sh-ex">品目を仕入先や用途などでまとめて並べます。2つまで作れます。</p>
            <label class="ht-sh-lb">分類の名前<input v-model="newAxis" type="text" maxlength="20" placeholder="例：仕入先" class="ht-sh-in" /></label>
            <button type="submit" class="ht-sh-b add" :disabled="!newAxis.trim()"><b>作成する</b></button>
          </form>
          <template v-else-if="sheet === 'cls'">
            <button v-for="a in axesProgress" :key="a.idx" type="button" class="ht-sh-b" @click="pickSheet(() => openSortAxis(a.idx))">
              <b>{{ a.name }}</b>
              <span class="ht-sh-bar" aria-hidden="true"><span :style="{ width: (a.total ? a.assigned / a.total * 100 : 0) + '%' }"></span></span>
              <small :class="{ ok: a.assigned >= a.total }">{{ a.assigned >= a.total ? 'そろっています' : `${a.assigned} / ${a.total} 品目` }}</small>
            </button>
            <button v-if="freeSlot >= 0" type="button" class="ht-sh-b add" @click="pickSheet(() => addSortAxis())"><b>＋ 並びを作成</b></button>
          </template>
        </section>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
/* ホームは上部1行と、その下の上下2画面（D-046）。上部は止めたまま。
   背景（.ht-bg）はホーム全体の後ろで、アプリの輪が2本、別々の速さで傾きを変える（User決定 2026-11-28）。
   動かすのは HTML の要素の transform だけ（GPU で動く。SVG の中は動かさない＝描き直さない） */
.ht { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.ht-bg { position: absolute; inset: 0; z-index: 0; overflow: hidden; pointer-events: none; }
.ht-defs { position: absolute; }
.ht-artw { position: absolute; inset: 0; }
.ht-stage { position: absolute; left: 50%; top: 56%; width: max(150%, 560px); aspect-ratio: 380 / 291; transform: translate(-50%, -50%); }
.ht-lay { position: absolute; inset: 0; transform-origin: 50% 52%; will-change: transform; }
.ht-lay svg { display: block; width: 100%; height: 100%; overflow: visible; }
.ht-rl { fill: none; stroke-width: 1.6; opacity: .5; vector-effect: non-scaling-stroke; }
.ht-rl.soft { stroke-width: 10; opacity: .09; }   /* にじみ（ぼかしは使わず太い線を薄く） */
.ht-lay.l1 { animation: ht-tilt-a 23s ease-in-out infinite alternate; }
.ht-lay.l2 { animation: ht-tilt-b 31s ease-in-out infinite alternate; }
.ht-lay.l2 .ht-rl { opacity: .3; }
@keyframes ht-tilt-a { from { transform: rotate(-3deg); } to { transform: rotate(4deg); } }
@keyframes ht-tilt-b { from { transform: rotate(14deg) scale(.86); } to { transform: rotate(6deg) scale(.9); } }
.ht-bg.paused .ht-lay { animation-play-state: paused; }
@media (prefers-reduced-motion: reduce) { .ht-lay { animation: none; } }
/* 月のモチーフ。動きの名前はクラス（k-fall など）、速さ・遅れ・揺れ幅は style（services/seasonBg.js） */
.ht-mot { position: absolute; inset: 0; overflow: hidden; }
.ht-p { position: absolute; top: 0; left: 0; will-change: transform, opacity; animation-iteration-count: infinite; }
.ht-p svg { display: block; overflow: visible; }
.ht-bg.paused .ht-p { animation-play-state: paused; }
.k-fall { animation-name: ht-fall; animation-timing-function: linear; }
.k-rise { animation-name: ht-rise; animation-timing-function: ease-out; }
.k-rain { animation-name: ht-rain; animation-timing-function: linear; }
.k-twinkle { animation-name: ht-twinkle; animation-timing-function: ease-in-out; }
.k-burst { animation-name: ht-burst; animation-timing-function: cubic-bezier(.2, .7, .3, 1); }
.k-sway { opacity: .7; transform-origin: 50% 100%; animation-name: ht-sway; animation-timing-function: ease-in-out; animation-direction: alternate; }
.k-glow { animation-name: ht-glow; animation-timing-function: ease-in-out; animation-direction: alternate; }
.k-drift { left: 0; opacity: var(--op); animation-name: ht-drift; animation-timing-function: linear; }
.k-halo { width: 260px; height: 260px; margin: -130px 0 0 -130px; border-radius: 50%;
  background: radial-gradient(closest-side, rgba(251,146,60,.32), rgba(251,191,36,.12) 55%, transparent);
  animation-name: ht-halo; animation-timing-function: ease-in-out; animation-direction: alternate; animation-duration: 12s !important; }
@keyframes ht-fall { 0% { transform: translate(0, -6vh) rotate(0deg); opacity: 0; } 8% { opacity: var(--op); }
  50% { transform: translate(var(--sw), 50vh) rotate(var(--r1)); } 92% { opacity: var(--op); } 100% { transform: translate(var(--sw2), 106vh) rotate(var(--r2)); opacity: 0; } }
@keyframes ht-rise { 0% { transform: translate(0, 100vh) scale(.6); opacity: 0; } 15% { opacity: var(--op); } 100% { transform: translate(var(--sw), 25vh) scale(1.15); opacity: 0; } }
@keyframes ht-rain { 0% { transform: translate(30px, -6vh); opacity: 0; } 10% { opacity: var(--op); } 90% { opacity: var(--op); } 100% { transform: translate(-40px, 106vh); opacity: 0; } }
@keyframes ht-twinkle { 0%, 100% { transform: scale(.5); opacity: 0; } 50% { transform: scale(1.05); opacity: var(--op); } }
@keyframes ht-burst { 0% { transform: scale(.15); opacity: 0; } 4% { opacity: var(--op); } 18% { transform: scale(1); opacity: calc(var(--op) * .7); } 26%, 100% { transform: scale(1.08); opacity: 0; } }
@keyframes ht-sway { from { transform: rotate(-5deg); } to { transform: rotate(7deg); } }
@keyframes ht-glow { from { opacity: .45; } to { opacity: .95; } }
@keyframes ht-drift { from { transform: translateX(-40vw); } to { transform: translateX(110vw); } }
@keyframes ht-halo { from { transform: scale(.9); opacity: .55; } to { transform: scale(1.06); opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .ht-mot { display: none; } }
.ht-hd { position: relative; z-index: 1; flex: none; display: flex; align-items: center; gap: 8px; color: var(--text, #12303a);
  padding: calc(12px + env(safe-area-inset-top, 0px)) 16px 6px; }
.ht-store { font-size: 11px; font-weight: 700; padding: 2px 9px; border-radius: 999px; background: rgba(14,116,144,.08); border: 1px solid rgba(14,116,144,.2); color: var(--text-muted); max-width: 34%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ht-when { margin-left: auto; display: flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 700; color: var(--text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ht-wx { display: inline-flex; align-items: center; gap: 2px; }

/* 下の余白は多めに: 実機ではホームバーの分などで下部ナビが高くなり、最後の行の名前がナビに隠れて
   そこまで送れなかった（User報告 2026-11-28）。端末の差があっても最後の行がナビの上まで上がるように */
.ht-body { position: relative; z-index: 1; flex: 1; min-height: 0;
  display: flex; overflow-x: auto; overflow-y: hidden; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
  /* 2画面を横に1画面ずつ止める（D-066） */
  scroll-snap-type: x mandatory; scrollbar-width: none; }
.ht-body::-webkit-scrollbar { display: none; }
/* 1画面の高さ＝見えている枠。下部ナビに隠れない分（端末差あり）を各画面の下に取る */
.ht-page { flex: 0 0 100%; width: 100%; height: 100%; box-sizing: border-box; scroll-snap-align: start; scroll-snap-stop: always; display: flex; flex-direction: column;
  padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px)); overflow: hidden; }   /* 下のメニューはやめた（2026-11-28） */
/* 本日の状況: 上の「残り」は止めたまま、欄（.ht-list）だけを下へスクロール。＋とカレンダーは右下に浮かせる（User 2026-12-06） */
.ht-page.p1 { position: relative; padding-top: 10px; padding-bottom: 0; }
.ht-page.p2 { padding-top: 14px; }
.ht-modes { position: relative; z-index: 2; }
/* PC の幅では切り替えず、2つを横に並べる */
@media (min-width: 1024px) {
  .ht-body { scroll-snap-type: none; overflow-x: hidden; overflow-y: auto; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; }
  .ht-page { width: auto; height: auto; overflow: visible; }
  .ht-page.p2 { padding-top: 14px; }
  .ht-list { overflow: visible; }
  .ht-modes { display: none; }
}
.ht-today { position: relative; z-index: 1; flex: 1; min-height: 0; display: flex; flex-direction: column; color: var(--text); }
.ht-list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain; -webkit-overflow-scrolling: touch;
  display: grid; gap: 12px; align-content: start; padding: 6px 14px calc(104px + env(safe-area-inset-bottom, 0px)); }
.ht-nw { flex: none; font-style: normal; font-size: 10px; font-weight: 900; color: #fff; background: #e11d48; border-radius: 6px; padding: 0 5px; line-height: 17px; }
/* 欄（イベント／今日のやること／進行中／過ぎたタスク）。中に1件ずつカードを並べる（User 2026-12-06） */
/* 欄は枠で囲まず、見出し（色の印・件数）とカードだけ。カードの左に欄の色の細い線（User 2026-12-06「窮屈」） */
/* 色はカードに付けず、欄（くくり）に薄く敷くだけ（User 2026-12-06「なるべくカラフルにしない」） */
.ht-box { --c: #0e7490; display: grid; gap: 6px; padding: 8px; border-radius: 18px; background: color-mix(in srgb, var(--c) 6%, transparent); }
.ht-box.ev { --c: #b4632a; }
.ht-box.pg { --c: #6a5fa8; }
.ht-box.ps { --c: #c0392b; }
.ht-box.ap { --c: #5f7882; }
.ht-box.rt { --c: #3f7d5c; }
.ht-rtn .ht-nm { min-width: 0; flex: 1 1 auto; }
.ht-hm { flex: none; display: grid; grid-template-columns: repeat(7, 9px); grid-auto-rows: 9px; gap: 3px; }
.ht-hm i { border-radius: 2px; background: #e3ebee; }
.ht-hm i.done { background: #3f9d6b; }
.ht-hm i.partial { background: #a7d7bb; }
.ht-hm i.none { background: #e3ebee; box-shadow: inset 0 0 0 1px #cfdadf; }
.ht-hm i.open { background: #fff; box-shadow: inset 0 0 0 1.5px #3f9d6b; }
.ht-card { position: relative; display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 12px 0 14px; border-radius: 12px; background: #fff;   /* 縦は詰めて多く見せる（User 2026-12-07） */
  border: none; box-shadow: 0 2px 10px rgba(6, 34, 43, .08); box-sizing: border-box; width: 100%; overflow: hidden; }
button.ht-card { font: inherit; color: inherit; text-align: left; cursor: pointer; }
button.ht-card:active, .ht-card .ht-nm:active { background: #f4fafb; }
.ht-go { flex: none; font-size: 18px; font-weight: 700; color: #a9bcc2; }
.ht-fabs { position: absolute; right: 16px; bottom: calc(18px + env(safe-area-inset-bottom, 0px)); z-index: 3; display: flex; align-items: center; gap: 12px; }
.ht-fab { width: 56px; height: 56px; border-radius: 50%; border: none; display: grid; place-items: center; cursor: pointer; box-shadow: 0 6px 18px rgba(6,34,43,.28); }
.ht-fab.add { background: var(--btn-bg); color: var(--btn-fg); box-shadow: 0 6px 18px rgba(34, 211, 238, .45); }
.ht-fab.cal { width: 50px; height: 50px; border-radius: 16px; background: #fff; color: var(--primary, #0e7490); }   /* カレンダーは四角（＋と見分ける・User 2026-12-06） */
.ht-fab:active { transform: scale(.96); }
/* 済んだ瞬間: ○が緑に塗られて✓が弾み、カードが光ってから縮んで消える（User 2026-12-06） */
.ht-card.done { animation: ht-done-card .52s ease-in forwards; pointer-events: none; }
.ht-card.done .ht-ck { background: var(--ok, #22a55a); border-color: var(--ok, #22a55a); color: #fff; animation: ht-done-ck .34s cubic-bezier(.3,1.6,.5,1) both; }
.ht-card.done .ht-nm b { text-decoration: line-through; text-decoration-color: rgba(34,165,90,.7); color: var(--text-muted); transition: color .2s; }
@keyframes ht-done-ck { 0% { transform: scale(.6); } 60% { transform: scale(1.25); } 100% { transform: scale(1); } }
@keyframes ht-done-card {
  0% { box-shadow: 0 2px 10px rgba(6,34,43,.08); background: #fff; }
  35% { box-shadow: 0 0 0 3px rgba(34,165,90,.25), 0 6px 18px rgba(34,165,90,.25); background: #f0fbf4; transform: scale(1.015); }
  100% { opacity: 0; transform: translateX(24px) scale(.96); background: #f0fbf4; }
}
@media (prefers-reduced-motion: reduce) { .ht-card.done, .ht-card.done .ht-ck { animation: none; } }
.ht-bxh { display: flex; align-items: center; gap: 6px; padding: 0 4px; }
.ht-bxh::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--c); }
.ht-bxh b { font-size: 13px; font-weight: 900; letter-spacing: .06em; color: var(--text); }
.ht-bxh span { font-size: 11px; font-weight: 800; color: var(--text-muted); font-variant-numeric: tabular-nums; }

.ht-evt { flex: none; width: 44px; display: grid; justify-items: center; font-size: 13px; font-weight: 900; color: var(--text); font-variant-numeric: tabular-nums; line-height: 1.15; }
.ht-evt small { font-size: 10px; font-weight: 800; opacity: .8; }
.ht-t1 { display: flex; align-items: center; gap: 6px; min-width: 0; }
.ht-t1 b { min-width: 0; }
.ht-kd { flex: none; font-style: normal; font-size: 10px; font-weight: 800; border-radius: 6px; padding: 0 6px; line-height: 17px; background: #eef2f3; color: #5b6f78; }
.ht-t2 { font-size: 11.5px; font-weight: 700; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ht-ck { flex: none; width: 26px; height: 26px; border-radius: 50%; border: 2px solid #bcd3d9; background: #fff; color: transparent; display: grid; place-items: center; padding: 0; cursor: pointer; transition: background .15s, border-color .15s; }
.ht-ck:active { background: var(--ok, #22a55a); border-color: var(--ok, #22a55a); color: #fff; }
.ht-ck.open { border-style: dashed; }
.ht-nm { flex: 1; min-width: 0; display: grid; gap: 1px; border: none; background: none; padding: 6px 0; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.ht-nm b { font-size: 14px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ht-bar { position: relative; height: 4px; border-radius: 2px; background: #e3eaec; }
.ht-bar i { display: block; height: 100%; background: #5f7882; border-radius: 2px; }
/* 予定ではここまで（始まり〜締め切りの今日の位置） */
.ht-bar s { position: absolute; top: -3px; width: 2px; height: 10px; margin-left: -1px; border-radius: 1px; background: #12303a; }
.ht-rt { flex: none; font-size: 12px; font-weight: 800; color: var(--text-muted); font-variant-numeric: tabular-nums; }
.ht-rt.late { color: #dc2626; } .ht-rt.today { color: #b4632a; } .ht-rt.tmr { color: var(--text-muted); } .ht-rt.prog { color: var(--text-muted); font-size: 11px; }
.ht-now { display: flex; align-items: center; gap: 6px; font-size: 10.5px; font-weight: 900; color: var(--primary); font-variant-numeric: tabular-nums; padding: 2px 0; }
.ht-now::before, .ht-now::after { content: ""; height: 1.5px; background: var(--primary); opacity: .45; }
.ht-now::before { width: 8px; } .ht-now::after { flex: 1; }
.ht-undo { position: fixed; left: 50%; bottom: calc(24px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%); z-index: 60; display: flex; align-items: center; gap: 12px; width: max-content; max-width: calc(100vw - 24px); box-sizing: border-box;
  padding: 10px 10px 10px 16px; border-radius: 14px; background: #12303a; color: #fff; font-size: 13.5px; font-weight: 700; box-shadow: 0 8px 24px rgba(0,0,0,.25); }
.ht-undo span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ht-undo button { flex: none; border: none; border-radius: 9px; padding: 7px 12px; background: #fff; color: var(--primary); font: inherit; font-weight: 800; cursor: pointer; }
.ht-none { font-size: 13px; color: var(--text-muted); font-weight: 700; text-align: center; padding: 14px 0; border-radius: 16px; background: rgba(255,255,255,.75); }


.ht-first { margin: 0; padding: 14px; border-radius: 18px; background: var(--surface, #fff); border: 1px solid var(--border, #d6e6ea); display: grid; gap: 4px; }
.ht-first > b { font-size: 15px; font-weight: 800; color: var(--text); }
.ht-first > small { font-size: 12.5px; color: var(--text-muted); line-height: 1.6; }
.ht-first-acts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
.ht-first-acts button { min-height: 56px; border-radius: 14px; border: 1px solid var(--border, #d6e6ea); background: var(--surface, #fff); color: var(--text); font-size: 14px; font-weight: 800; cursor: pointer; display: grid; gap: 2px; align-content: center; padding: 6px 8px; }
.ht-first-acts button.pri { border: none; background: var(--grad-btn); color: var(--on-grad); }
.ht-first-acts button small { font-size: 11px; font-weight: 700; opacity: .8; }
.ht-grid { margin: 16px 14px 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
/* 並べ替え（端末ごと・User 2026-12-07） */
.ht-grid.arranging .ht-sc { touch-action: none; animation: ht-jig .24s ease-in-out infinite alternate; user-select: none; -webkit-user-select: none; }
.ht-grid.arranging .ht-sc:nth-child(2n) { animation-delay: .12s; }
.ht-grid .ht-sc.dragging { animation: none; transform: scale(1.08); box-shadow: 0 10px 24px rgba(6,34,43,.18); z-index: 3; }
@keyframes ht-jig { from { transform: rotate(-1.2deg); } to { transform: rotate(1.2deg); } }
.ht-mv-move { transition: transform .2s ease; }
.ht-arr { display: flex; align-items: center; gap: 8px; margin: 12px 14px 0; padding: 8px 8px 8px 14px; border-radius: 14px; background: #12303a; color: #fff; font-size: 13px; font-weight: 700; }
.ht-arr span { flex: 1; min-width: 0; }
.ht-arr button { flex: none; min-height: 34px; padding: 0 12px; border: none; border-radius: 10px; background: rgba(255,255,255,.14); color: #fff; font: inherit; font-weight: 800; cursor: pointer; }
.ht-arr button.ok { background: #fff; color: #12303a; }
.ht-arr-tip { margin: 14px 0 0; text-align: center; font-size: 11.5px; font-weight: 700; color: var(--text-muted); }
@media (prefers-reduced-motion: reduce) { .ht-grid.arranging .ht-sc { animation: none; } }
.ht-sc { position: relative; border: none; font: inherit; color: var(--text); background: var(--surface); border-radius: 18px; padding: 14px 4px 11px; text-align: center; box-shadow: 0 1px 4px rgba(0,0,0,.05); cursor: pointer; min-width: 0; }
.ht-sc:disabled { opacity: .6; }
/* 仮のメニュー（まだ押せない） */
.ht-sc.soon { opacity: 1; background: #eef2f3; box-shadow: none; cursor: default; }
.ht-sc.soon .ht-ic { color: #9aabb0; background: #e2e8ea; }
.ht-sc.soon b { color: #9aabb0; }
.ht-soon { display: block; margin-top: 1px; font-size: 9.5px; font-weight: 800; color: #9aabb0; }
.ht-lock { position: absolute; right: 3px; bottom: 3px; width: 17px; height: 17px; border-radius: 6px; display: grid; place-items: center; font-style: normal; color: #fff; background: #4c6a72; box-shadow: 0 0 0 1.5px #fff; }
.ht-ic { position: relative; width: 44px; height: 44px; margin: 0 auto 7px; border-radius: 14px; display: grid; place-items: center; color: var(--primary); background: linear-gradient(145deg, #ecfeff, #e0f2fe); }
.ht-sc.hot .ht-ic { color: #fff; background: linear-gradient(145deg, #0e7490, #0b3b48); box-shadow: 0 0 0 2px rgba(34,211,238,.35), 0 6px 14px rgba(14,116,144,.35); }
.ht-sc.ord .ht-ic { color: #c2410c; background: linear-gradient(145deg, #fff7ed, #ffedd5); }
/* 始まっている棚卸・発注: 光る（中断中は止まったまま、進行中は外の輪が回って後ろが脈打つ） */
.ht-ic { position: relative; }
.ht-ic svg { position: relative; }
.ht-sc.run .ht-ic { color: #fff; background: linear-gradient(145deg, #0e7490, #0b3b48); box-shadow: 0 0 0 2px rgba(34,211,238,.35), 0 6px 14px rgba(14,116,144,.35); }
.ht-sc.ord.run .ht-ic { background: linear-gradient(145deg, #ea580c, #9a3412); box-shadow: 0 0 0 2px rgba(251,146,60,.35), 0 6px 14px rgba(234,88,12,.35); }
.ht-halo { position: absolute; inset: -9px; border-radius: 20px; background: radial-gradient(closest-side, rgba(34,211,238,.55), rgba(52,211,153,.2) 65%, transparent); animation: ht-pulse 1.8s ease-in-out infinite; }
.ht-spin { position: absolute; inset: -5px; border-radius: 18px; padding: 2px; background: conic-gradient(from 0deg, transparent 0 55%, #22d3ee 75%, #34d399 90%, transparent);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; animation: ht-spin 2.4s linear infinite; }
.ht-sc.ord .ht-halo { background: radial-gradient(closest-side, rgba(251,146,60,.55), rgba(251,191,36,.2) 65%, transparent); }
.ht-sc.ord .ht-spin { background: conic-gradient(from 0deg, transparent 0 55%, #fb923c 75%, #fbbf24 90%, transparent); }
@keyframes ht-pulse { 0%, 100% { opacity: .55; transform: scale(1); } 50% { opacity: 1; transform: scale(1.12); } }
@keyframes ht-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ht-halo, .ht-spin { animation: none; } }
.ht-sc b { font-size: 12.5px; display: block; }
/* 狭い画面（320px）で「品目リスト整理」が「整／理」と折れないよう、小さくして1行に（2026-11-09 触診） */
@media (max-width: 359px) { .ht-sc b { font-size: 11px; letter-spacing: -.02em; white-space: nowrap; } }
.ht-sh-bg { position: fixed; inset: 0; z-index: 60; background: rgba(6,34,43,.42); display: flex; align-items: flex-end; }
.ht-sh { width: 100%; box-sizing: border-box; background: var(--surface, #fff); border-radius: 22px 22px 0 0; padding: 14px 16px calc(22px + env(safe-area-inset-bottom)); display: grid; gap: 10px; }
.ht-sh-h { display: flex; align-items: center; }
.ht-sh-h b { flex: 1; font-size: 16px; }
.ht-sh-h button { border: none; background: none; font-size: 16px; color: var(--text-muted); cursor: pointer; min-width: 40px; min-height: 40px; }
.ht-sh-b { display: grid; gap: 4px; text-align: left; border: none; border-radius: 14px; background: #f2fafc; padding: 14px; font: inherit; color: var(--text); cursor: pointer; }
.ht-sh-b b { font-size: 15px; }
.ht-sh-b small { font-size: 11.5px; font-weight: 700; color: var(--text-muted); }
.ht-sh-b small.ok { color: #17663a; }
.ht-sh-b.add { background: none; border: 1.5px dashed #9ccfdb; color: #0b5f73; }
.ht-sh-b.route { background: #f5f3ff; box-shadow: inset 0 0 0 2px #7c3aed; }
.ht-sh-b.route b { color: #6d28d9; }
.ht-sh-b.route .ht-sh-bar span { background: #7c3aed; }
.ht-sh-b small.more { color: #b45309; }
.ht-sh-alert { display: flex; justify-content: space-between; align-items: center; border: none; border-radius: 12px; background: #fef2f2; color: #b91c1c; font: inherit; font-size: 13px; font-weight: 800; padding: 11px 14px; cursor: pointer; margin-top: -4px; }
.ht-sh-h .ht-sh-back { font-size: 24px; line-height: 1; min-width: 32px; text-align: left; padding: 0; }
.ht-sh-new { display: grid; gap: 10px; }
.ht-sh-ex { margin: 0; font-size: 13px; line-height: 1.7; color: var(--text); background: #f2fafc; border-radius: 12px; padding: 12px; }
.ht-sh-lb { display: grid; gap: 4px; font-size: 12px; font-weight: 800; color: var(--text-muted); }
.ht-sh-in { font-size: 16px; padding: 10px 12px; border: 1.5px solid #c9dde3; border-radius: 10px; }
.ht-sh-new .ht-sh-b.add { text-align: center; }
.ht-sh-new .ht-sh-b.add:disabled { opacity: .45; cursor: default; }
.ht-sh-bar { height: 6px; border-radius: 3px; background: #dbeef2; overflow: hidden; }
.ht-sh-bar span { display: block; height: 100%; background: #0e7490; }
.ht-bd { position: absolute; z-index: 2; top: 8px; right: 8px; font-size: 9.5px; font-weight: 800; border-radius: 999px; padding: 1px 6px; }
.ht-bds { position: absolute; z-index: 2; top: 8px; right: 8px; display: grid; justify-items: end; gap: 3px; }
.ht-bds .ht-bd { position: static; }
.ht-bd.red { background: #fee2e2; color: #b91c1c; }
.ht-bd.cy { background: #cffafe; color: var(--primary-deep); }
.ht-bd.or { background: #ffedd5; color: #c2410c; }
.ht-bd.cy.live { background: #0e7490; color: #fff; }
.ht-bd.or.live { background: #ea580c; color: #fff; }
</style>
