<script>
import { ref, watch } from 'vue'
// App から参照する（戻る操作・ホームへ戻るときのリセット）。
// _persistedTab: 'home' = トップ / 'calendar' = 業務 / 'sessions' = 在庫
// （レポート・設定のタブはやめ、ホームのショートカットから開く画面にした・User決定 2026-11-27）
// 再読み込みしても同じ画面に留まるのは nav.js（履歴に開いていた画面の名前を持つ）。ここでは覚えない
export const _persistedTab  = ref('home')
// レポート（在庫分析）と設定は、ホームの上に重ねて開く画面（User決定 2026-11-27・以前は下部ナビのタブ）。
// モジュール側に持つ: 棚卸の詳細を見て戻ったときもレポートのまま。棚卸から戻るときは App が閉じる
export const _showDashboard = ref(false)
export const _showSettings  = ref(false)
export const _showHistory  = ref(false)   // 履歴（メニューから・User決定 2026-11-29）
export const _showOrders    = ref(false)
</script>

<script setup>
/**
 * ホーム（画面の再設計「表がホーム」・proposals.md 2026-09-30）。
 *
 * 起動したら品目・在庫の表（InventoryTable）が見える。棚卸・発注を始めると同じ表が
 * 青・橙に変わる（セッション画面）。上の段は、中断中のセッション → 今日のやること →
 * 操作ボタン（棚卸・発注・入出庫）。下部ナビは 在庫（ここ）／履歴／管理。
 *
 * 以前は縦長のカード（データ管理・棚卸・品目・履歴・β仕入れ）とダッシュボードタブで、
 * 最初の画面が「とっつきにくい」（User 2026-09-30）。確認はブラウザの confirm をやめて
 * 下から出るシートで訊く（OK/キャンセルの意味が読みにくかった）。
 */
import { askConfirm, notify } from '../composables/askConfirm.js'
import LineIcon from './LineIcon.vue'
import { computed, onMounted, onUnmounted, nextTick, defineAsyncComponent } from 'vue'   // ref・watch は上の <script> で読んでいる
import { useLayerWhile } from '../composables/useEscapeKey.js'
import { registerRestorer, restoreLayers } from '../composables/nav.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { isAuthenticated, isAdmin, logout, currentStaff, ROLE_LABELS, can, denyMessage, canSeeReport, ownerName, pinUpgrade, pinUpgradeOverdue } from '../composables/useAuth.js'
import PinChangeSheet from './PinChangeSheet.vue'
import SettingsList from './SettingsList.vue'
import ChecklistsPage from './ChecklistsPage.vue'
import ChecklistRunSheet from './ChecklistRunSheet.vue'
import ChecklistTemplatesPage from './ChecklistTemplatesPage.vue'
import TaskAddSheet from './TaskAddSheet.vue'
import TaskDetailPage from './TaskDetailPage.vue'
import ProgressSheet from './ProgressSheet.vue'
const StaffPage = defineAsyncComponent(() => import('./StaffPage.vue'))   // 開いたときに読む（PERF-01。レポートも）
import { staffPageOpen } from '../composables/staffNav.js'
import DataPort from './DataPort.vue'
import { useSessionLauncher } from '../composables/useSessionLauncher.js'
import { deleteSnapshotFromD1 } from '../composables/useStore.js'
import { useConfig } from '../composables/useConfig.js'
import { useHistory } from '../composables/useHistory.js'
import { settingsSection, showOrderSchedule, orderScheduleFocusId, pendingDiscardId, pendingDiscardConfirmed, pendingImportFile } from '../composables/appMenuState.js'
import { canDiscardSession } from '../composables/sessionRights.js'
import OrderScheduleModal from './OrderScheduleModal.vue'
import OrderBaseModal from './OrderBaseModal.vue'
import { useStockView } from '../composables/useStockView.js'
import { hasSchedule, scheduleName } from '../services/orderScheduleUtil.js'
import StockPage from './StockPage.vue'
const ManagerDashboard = defineAsyncComponent(() => import('./ManagerDashboard.vue'))
import LoadingSpinner from './LoadingSpinner.vue'
import HomeTop from './HomeTop.vue'
import JournalPage, { openJournalDay, openJournalMonth, journalDayReq } from './JournalPage.vue'
import { localDateKey } from '../utils/localDate.js'
import { taskById } from '../composables/useTasks.js'
import { checklists } from '../composables/useChecklists.js'
import MasterManagePage from './MasterManagePage.vue'
import SettingsPage from './SettingsPage.vue'
import HistoryHub from './HistoryHub.vue'
import HideManagePage from './HideManagePage.vue'

const props = defineProps({
  liveItemCount:  { type: Number, default: null },
  liveSessionId:  { type: [String, null], default: null },
  newSessionId:   { type: [String, null], default: null },
})
const emit = defineEmits(['startSession', 'resumeSession', 'calendarShown', 'viewSession', 'back', 'deleteSession', 'noOpenStock', 'openSettings', 'openMaster', 'openUpgrade', 'startPractice', 'openFeedback', 'clearMaster'])

const { config, itemCount, setEmptyList, removeItemsAddedIn, restoreAddedItems } = useConfig()
const { getSnapshots, deleteSnapshotLocal } = useHistory()

const tab = _persistedTab

// ── 下部ナビのタブ（ホーム → 在庫 → 日誌 → レポート → 設定）。押して移る（左右のスワイプはやめた・2026-10-14） ──
// 履歴は以前は別ページで、開くと下部ナビが消えた（User 2026-09-30）。ホームのタブにした。
// レポート（在庫分析）と、データ管理を統合した管理を加えた（User決定 2026-10-01）。
// 履歴カレンダーは下部ナビから外し、レポートの一番上から開く独立した画面にした。タブ送りのスワイプと
// カレンダーの月送りのスワイプが重なって使いにくかった（User 2026-10-01）
// カレンダー（履歴カレンダーをタブにした・User決定 2026-10-04）。日ごとに予定・やること・記録を並べる
// アルバイトには金額を見せないので、レポートのタブは飛ばす（段 2-3）
// トップ（ホーム）を先頭に（User決定 2026-10-07）
// ホーム → 業務 → 在庫 の3つ（User決定 2026-11-27）。レポート・設定はホームのショートカットから開く画面へ。
// HACCP を入れるときは 4つめのタブにする予定（HACCP を使う店だけ）
const tabsNow = () => ['home', 'calendar', 'sessions']
// トップの「今日のやること」→ 日誌のリスト
// ホームの2枚は行き先を分ける（User 2026-11-08）: 今日のやること → 今日の一覧 ／ 店の今 → 今日の予定ボード・押した業務の中身
// オーナーの暗証番号を6桁へ（D-036・案A）。4桁の店はホームで知らせる。「あとで」はその日だけ。期限を過ぎたら閉じられない
const pinPrompt = ref(false)
function _pinSnoozed() { try { return localStorage.getItem(STORAGE_KEYS.pinPromptSnooze) === localDateKey() } catch (_) { return false } }
watch([pinUpgrade, pinUpgradeOverdue, isAuthenticated], ([v, late, auth]) => {
  if (auth && v && (late || !_pinSnoozed())) pinPrompt.value = true
  if (!auth) pinPrompt.value = false   // 変えたあとは「変えました」を見せてから閉じる（v が null になっても閉じない）
}, { immediate: true })
function laterPin() {
  try { localStorage.setItem(STORAGE_KEYS.pinPromptSnooze, localDateKey()) } catch (_) {}
  pinPrompt.value = false
}
function openJournalCalendar() { openJournalMonth(); goTab('calendar') }
// ホームのカードを押したら、ホームの上にその詳細を開く（一覧を通さない・User 2026-12-06）
const homeTask = ref(null)       // やること・イベント・進行中の詳細の画面（task id）
const homeProg = ref(null)       // 進行中は専用のシート
function openHomeItem(r) {
  if (!r) return
  if (r.type === 'task' || r.type === 'event') homeTask.value = r.id
  else if (r.type === 'progress') {
    const t = taskById(r.id)
    if (t) homeProg.value = t
  } else if (r.type === 'list') {
    const cl = checklists.value.find(c => c.id === r.clId)
    if (cl) routineRun.value = { cl, date: r.date || localDateKey(), slot: r.slot || '' }
  }
}
// 業務の「まだ入庫していない発注」→ 品目・在庫の入出庫に、その発注を入れて開く
function receiveOrder(o) { goTab('sessions'); stockRef.value?.importOrder?.(o) }
function goTab(next) {
  const tabs = tabsNow()
  if (!tabs.includes(next) || next === tab.value) return
  leavingSub.value = ''
  tab.value = next
}
// 業務・在庫を閉じてホームへ（右へ滑らせて消す）。右へ引いて戻る操作はやめた（User決定 2026-12-04）
const leavingSub = ref('')
let _leaveT = null
async function closeSub() {
  if (tab.value === 'home') return
  // 在庫で入れた入出庫を記録していない（下書きは端末に残る・User決定 2026-12-03）
  if (tab.value === 'sessions' && stockRef.value?.hasDraft?.()) {
    const n = stockRef.value.draftSize()
    if (!await askConfirm({ title: '記録していない入出庫があります', body: `${n}品目の数を入れたまま、まだ記録していません。入れた数は残るので、あとで続きから記録できます。`, ok: '残して戻る', cancel: '戻らない' })) return
  }
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduce || typeof requestAnimationFrame !== 'function') { goTab('home'); return }
  leavingSub.value = tab.value
  clearTimeout(_leaveT); _leaveT = setTimeout(() => { if (leavingSub.value) goTab('home') }, 200)
}
onUnmounted(() => clearTimeout(_leaveT))
// カレンダーを開いたら、発注・入出庫の記録を取り込み直す（App が受ける）
watch(tab, t => { if (t === 'calendar') emit('calendarShown') }, { immediate: true })

// セッションの一覧・開始・再開・破棄・ルーム状態（共通の部品）
const launcher = useSessionLauncher()
const {
  loading, error, startingKind, deletingId, discarded, restoringId,
  activeSession, otherActiveSessions, activeOrderSession, completedSessions, liveRoom,
} = launcher

onMounted(async () => {
  const loaded = await launcher.load()
  if (loaded === 'unauthorized') { emit('back'); return }
  // 続きのある棚卸が1つも無ければ、手元に残った途中の数を捨てさせる（品目の削除が止まらないように・User報告 2026-10-27）
  if (loaded === 'ok' && !launcher.sessions.value.some(s => s.status !== 'completed' && (s.type ?? 'stock') === 'stock')) emit('noOpenStock')
  launcher.startRoomPolling()
  // 棚卸中・発注中の破棄ボタンから戻ってきた。確認を済ませていればそのまま破棄、まだなら確認を開く
  const id = pendingDiscardId.value
  const confirmed = pendingDiscardConfirmed.value
  pendingDiscardId.value = null
  pendingDiscardConfirmed.value = false
  const target = id ? launcher.sessions.value.find(x => x.id === id && x.status !== 'completed') : null
  if (target && confirmed) await _discardNow(target)
  else if (target) askDiscard(target)
})
// アプリに戻ってきたら一覧を読み直す。開いたままの画面では、別の端末で完了した棚卸が
// 「中断中」のまま残って見える（そこから破棄すると完了済みを消してしまう）
// 裏で静かに読む（読み込み中にすると各タブが作り直され、入力途中のシートが消える・User報告 2026-11-28）
function _onVisible() { if (document.visibilityState === 'visible') launcher.load({ quiet: true }) }
onMounted(() => document.addEventListener('visibilitychange', _onVisible))
onUnmounted(() => { launcher.stopRoomPolling(); document.removeEventListener('visibilitychange', _onVisible) })

const stockRef = ref(null)   // StockPage（要補充の件数・＋の追加を借りる）

// ── 中断中のセッション（帯）────────────────────────────────
function _itemCount(session) {
  if (!session) return 0
  if (session.id === props.liveSessionId && props.liveItemCount > 0) return props.liveItemCount
  const r = liveRoom.value
  if (r?.isActive && session.id === r.sessionId && r.itemCount > 0) return r.itemCount
  return session.itemCount ?? 0
}
// トップの進行中のカード: そのセッションのルームが開いているときだけ、ルームの状態（人・最近の変更）を渡す
function liveFor(room, session) {
  return room?.isActive && session && room.sessionId === session.id ? room : null
}
const _WEEK = ['日', '月', '火', '水', '木', '金', '土']
function _hm(iso) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
function _mdw(d) { return `${d.getMonth() + 1}/${d.getDate()}（${_WEEK[d.getDay()]}）` }

// （今日のやることは出さない・User決定 2026-10-01）

// ── 前回の棚卸（開始シート）─────────────────────────────────
const lastStock = computed(() => {
  let best = null
  for (const s of completedSessions.value) {
    const t = new Date(launcher.stockAt(s))
    if (!Number.isNaN(t.getTime()) && (!best || t > best)) best = t
  }
  return best ? _mdw(best) : null
})
// トップのショートカット: 今日が発注日か・いちばん早い締切
const todayOrder = computed(() => {
  const dow = new Date().getDay()
  const list = (config.orderSchedules ?? []).filter(s => hasSchedule(s) && s.days.includes(dow))
  const deadlines = list.map(s => s.deadline).filter(Boolean).sort()
  return { isDay: list.length > 0, deadline: deadlines[0] || '' }
})
const todaySchedules = computed(() => {
  const dow = new Date().getDay()
  return (config.orderSchedules ?? []).map((s, i) => ({ s, i }))
    .filter(({ s }) => hasSchedule(s) && s.days.includes(dow))
    .map(({ s, i }) => `${scheduleName(s, i)}${s.deadline ? `（${s.deadline}締切）` : ''}`)
})

// ── シート ───────────────────────────────────────────────
// null | 'stock' | 'order' | { discard: session }
const sheet = ref(null)
const sameDay = ref(null)     // 同じ日の2回目のとき、今日の棚卸
function closeSheet() { sheet.value = null; sameDay.value = null }

const hasOwnList = computed(() => config.isCustom && itemCount.value > 0)

// できない操作は押した時点で止めて理由を出す（段 2-3。サーバーでも同じ表で止める）
const denyNote = ref('')
let _denyT = null
function _allowed(perm) {
  if (can(perm)) return true
  denyNote.value = denyMessage(perm)
  clearTimeout(_denyT); _denyT = setTimeout(() => { denyNote.value = '' }, 3200)
  return false
}
function openStockSheet()  { if (!_allowed('stock.start')) return; sameDay.value = null; sheet.value = 'stock' }
function openOrderSheet()  { if (!_allowed('order.start')) return; sheet.value = 'order' }

async function startStock({ room = false, force = false } = {}) {
  const r = await launcher.startStock({ force })
  if (r?.sameDay) { sameDay.value = r.sameDay; return }
  if (r?.session) { closeSheet(); emit('startSession', r.session, 'stock', { room }) }
}
async function startStockEmpty() {
  // 品目が無い（またはサンプル）→ 空のリストで始めて、数えながら登録する
  setEmptyList()
  await startStock({ force: true })
}
function resumeSameDay() { const s = sameDay.value; closeSheet(); emit('resumeSession', s) }

async function startOrder({ room = false } = {}) {
  const s = await launcher.startOrder()
  if (s) { closeSheet(); emit('startSession', s, 'order', { room }) }
}

function resume(session) {
  if (!_allowed(session?.type === 'order' ? 'order.start' : 'stock.start')) return
  closeSheet(); emit('resumeSession', session)
}
function askDiscard(session) {
  if (!_allowed('stock.discard')) return
  // 破棄できるのは、始めた人と管理者以上だけ（サーバーも断る・User決定 2026-12-08）
  if (!canDiscardSession(session)) { notify({ title: '破棄できません', body: '破棄できるのは、始めた人と管理者だけです。' }); return }
  // 再開した棚卸（完了を取り消して続けている）は破棄しない。元の完了の記録ごと消えてしまう（サーバーも断る・2026-11-30）
  if (session?.reopenedAt) { notify({ title: '再開中の棚卸は破棄できません', body: '直し終えたら、もう一度「完了」してください。' }); return }
  sheet.value = { discard: session }
}
async function confirmDiscard() {
  const s = sheet.value?.discard
  if (!s) return
  await _discardNow(s)
  closeSheet()
}
// 中断中の破棄。消す直前にサーバーを読み直し、完了済みなら消さない（launcher.remove）
async function _discardNow(s) {
  if (await launcher.remove(s, { confirmed: true })) {
    _dropItemsOf(s.id)
    emit('deleteSession', s.id)
  }
}
// 破棄して24時間以内のもの（元に戻せる）。残り時間は在庫の帯と同じ間隔で更新される launcher.now で数える
function discardRemain(d) {
  const ms = Date.parse(d.restorableUntil) - launcher.now.value
  if (!(ms > 0)) return 'まもなく'
  const h = Math.floor(ms / 3600_000), m = Math.floor((ms % 3600_000) / 60_000)
  return h > 0 ? `あと${h}時間` : `あと${Math.max(1, m)}分`
}
// 破棄したものを元に戻して、そのまま続きから始める（開始シートから）
const discardedStock = computed(() => discarded.value.filter(d => (d.type ?? 'stock') !== 'order'))
const discardedOrder = computed(() => discarded.value.filter(d => d.type === 'order'))
async function restoreAndResume(d) {
  if (!_allowed('stock.discard')) return
  const s = await launcher.restore(d)
  if (s) { _bringItemsBack(d.id); resume(s) }
}
// 破棄したセッションの最中に手で足した品目は残さない（破棄だから・User決定 2026-10-27）。
// 24時間は元に戻せるので、外した品目はこの端末に取っておき、戻したときに入れ直す
const _DROP_KEY = id => `${STORAGE_KEYS.discardedItemsPrefix}${id}`
function _dropItemsOf(id) {
  const out = removeItemsAddedIn(id)
  if (!out.length) return
  try { localStorage.setItem(_DROP_KEY(id), JSON.stringify({ at: Date.now(), items: out })) } catch (_) {}
}
// 元に戻せる期間（24時間）を過ぎた取り置きは捨てる
onMounted(() => {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (!k?.startsWith(STORAGE_KEYS.discardedItemsPrefix)) continue
      const at = JSON.parse(localStorage.getItem(k) || '{}').at ?? 0
      if (Date.now() - at > 26 * 3600_000) localStorage.removeItem(k)
    }
  } catch (_) {}
})
function _bringItemsBack(id) {
  try {
    const raw = localStorage.getItem(_DROP_KEY(id))
    if (!raw) return
    localStorage.removeItem(_DROP_KEY(id))
    restoreAddedItems(JSON.parse(raw).items)
  } catch (_) {}
}
// 品目マスタの一括削除。先に完了していない棚卸・発注をサーバーで消し、消せたときだけ品目を消す
// （品目だけ消えて、古い数量のまま再開・取り戻しができる状態を作らない）
async function onClearMaster(p) {
  if (!_allowed('item.admin')) return
  const ids = await launcher.purgeUnfinished()
  if (!ids) {
    notify({ title: '品目の削除をやめました', body: `中断中・破棄した棚卸と発注を消せませんでした。\n通信を確認して、もう一度お試しください。（${launcher.error.value}）` })
    return
  }
  emit('clearMaster', { ...p, purgedIds: ids })
}
const discardTarget = computed(() => (sheet.value && typeof sheet.value === 'object' ? sheet.value.discard : null))
const discardKind   = computed(() => (discardTarget.value?.type === 'order' ? '発注' : '棚卸'))

// ── 管理タブ ─────────────────────────────────────────────
// 発注の設定（以前は「仕入れ」ページの中。入出庫の画面を記録だけにしたため管理タブへ）
const { allItems, baseOf, unitOf, reorderHorizon } = useStockView()
const { setReorderPoint, setOrderAssumptions } = useConfig()
const showOrderBase = ref(false)
const routinesOpen = ref(false), routineRun = ref(null), templatesOpen = ref(false), taskAdd = ref(null)
// 追加の途中でチェック表を作りに行ったら、戻るときに打った中身ごと追加へ戻す（User 2026-11-10）
let _ctBack = null
function toTemplates(draft) { _ctBack = draft ? { ...taskAdd.value, draft } : null; taskAdd.value = null; templatesOpen.value = true }
function fromTemplates(extra = null) {
  templatesOpen.value = false
  const back = _ctBack; _ctBack = null
  if (extra?.template) { taskAdd.value = { template: extra.template }; return }
  if (back || extra) taskAdd.value = { ...(back || {}), ...(extra || {}) }
}
// スタッフの管理（段 2-1・管理者だけ）。ホームのカードと参加申請のやることから開く（2026-10-14・管理から移した）
const showStaff = staffPageOpen

// ── 取り込む・書き出す・品目ファイル（User決定 2026-10-14）──
const portRef = ref(null)
const itemFileInput = ref(null)
/** 品目が0件の画面の「ファイルからまとめて取込」: 管理へ移さず、その場でファイル選択を開く（押した操作の中で開く） */
function pickItemFile() {
  if (!_allowed('item.admin')) return
  itemFileInput.value?.click()
}
function onItemFile(e) {
  const f = e.target.files?.[0]
  e.target.value = ''
  if (!f) return
  pendingImportFile.value = f
  settingsSection.value = 'import'
}
const showReport = _showDashboard
const showSettings = _showSettings
const showHistory = _showHistory
const showHidden = ref(false)
// 履歴を開いたら、破棄して24時間以内の棚卸・発注を読み直す（「破棄」の行・User 2026-12-02）
watch(showHistory, v => { if (v) launcher.loadDiscarded?.() })
// 履歴の「棚卸・発注」で日を押した → 履歴を閉じて業務のその日へ
function onHistoryDay(d) { showHistory.value = false; openJournalDay(d); goTab('calendar') }
function onHomeGo(k) {
  if (k === 'staff') showStaff.value = true
  else if (k === 'import' || k === 'export') portRef.value?.open(k)
  else if (k === 'report') { if (canSeeReport.value) showReport.value = true }
  else if (k === 'settings') showSettings.value = true
  else if (k === 'history') showHistory.value = true
  else if (k === 'hidden') showHidden.value = true   // 品目整理の「非表示」（D-067）
  else if (k === 'work') goTab('calendar')        // 業務・在庫は以前のタブ。メニューから重ねて開く（User決定 2026-11-28）
  else if (k === 'inventory') goTab('sessions')
  else goTab(k)
}
const orderBaseRows = computed(() => allItems.value.map(item => ({
  item, category: config.categories?.[item] ?? '', ...baseOf(item),
})))
function openSchedule() {
  if (!_allowed('orderSettings')) return
  orderScheduleFocusId.value = null; showOrderSchedule.value = true
}
const historyTick = ref(0)
const dashboardSnapshots = computed(() => { void historyTick.value; return getSnapshots() })

// レポート：分析の月の棚卸から、その棚卸の詳細（品目一覧・参加者・変更履歴・レポート）へ
function openSnapshot(snap) {
  const id = snap?.sessionId
  if (!id) return
  const sess = launcher.sessions.value.find(x => x.id === id)
  emit('viewSession', sess ?? { id, status: 'completed', type: 'stock', startedAt: snap.date, endedAt: snap.savedAt ?? null })
}
// レポート：単価が無くて金額が出ないとき、在庫タブの「要確認」（単価なしが並ぶ）へ
function openPriceCheck() {
  showReport.value = false
  goTab('sessions')
  stockRef.value?.showCheck?.()
}
function onDeleteOrphan(snap) {
  const key = snap?.sessionId
  if (!key) return
  deleteSnapshotLocal(key)
  deleteSnapshotFromD1(key)
  historyTick.value++
}
async function onLogout() {
  if (!await askConfirm({ title: 'ログアウトしますか？', ok: 'ログアウト' })) return
  await logout()
  emit('back')
}

// 端末の戻る（nav.js）: 開いた順に1つずつ閉じる。名前のある層は再読み込みで開き直す
// 業務はカレンダーの層。その日は上に積む別の層（`day:YYYY-MM-DD`・DayTimeline）で、戻るでカレンダーへ（D-070）
useLayerWhile(() => tab.value !== 'home', () => closeSub(), { key: () => `sub:${tab.value}` })
useLayerWhile(() => sheet.value, () => closeSheet())
useLayerWhile(() => showOrderBase.value, () => { showOrderBase.value = false })
const historyTab = ref('')
const _restorers = [
  registerRestorer('sub', a => {
    const [t, pane, d] = a.split('/')
    if (t === 'calendar') {
      if (pane === 'list' && /^\d{4}-\d{2}-\d{2}$/.test(d || '')) openJournalDay(d)
      else openJournalMonth()
    }
    if (['sessions', 'calendar'].includes(t)) goTab(t)
  }),
  registerRestorer('day', d => { if (tab.value === 'calendar' && /^\d{4}-\d{2}-\d{2}$/.test(d || '')) journalDayReq.value = d }),
  registerRestorer('task', id => { if (id && taskById(id)) homeTask.value = id }),
  registerRestorer('staff', () => { if (isAuthenticated.value && isAdmin.value) showStaff.value = true }),
  registerRestorer('hidden', () => { showHidden.value = true }),
  registerRestorer('report', () => { if (canSeeReport.value) showReport.value = true }),
  registerRestorer('settings', () => { showSettings.value = true }),
  registerRestorer('history', t => { historyTab.value = t; showHistory.value = true }),
]
onUnmounted(() => _restorers.forEach(off => off()))
// 読み込みが済んだら、再読み込みの前に開いていた画面を開き直す
watch(loading, v => { if (!v) nextTick(() => restoreLayers()) }, { immediate: true })
</script>

<template>
  <div class="home">

    <LoadingSpinner v-if="loading" />

    <!-- 下のタブはやめた（User決定 2026-11-28）。ホームはいつも下にあり、業務・在庫はその上に重なる画面 -->
    <div class="home-panels">
    <!-- ── トップ（ホーム）とやること（User決定 2026-10-07）── -->
    <div v-if="!loading" class="home-panel top-panel">
      <HomeTop
        :covered="tab !== 'home' || showReport || showSettings || showHistory || showHidden"
        :active-session="activeSession"
        :active-order-session="activeOrderSession"
        :is-order-day="todayOrder.isDay"
        :order-deadline="todayOrder.deadline"
        :reorder-count="stockRef?.reorderCount ?? 0"
        :starting-kind="startingKind"
        :live="liveFor(liveRoom, activeSession)"
        :live-order="liveFor(launcher.liveOrderRoom.value, activeOrderSession)"
        :first-run="!loading && !hasOwnList && !activeSession"
        @first-import="pickItemFile"
        @first-count="startStockEmpty"
        @go="onHomeGo"
        @stock="openStockSheet"
        @order="openOrderSheet"
        @resume="resume"
        @add="taskAdd = {}"
        @open-calendar="openJournalCalendar"
        @open-item="openHomeItem"
      />
    </div>

    <!-- ── 在庫・業務: ホームの上に重なる画面。戻るは「‹ ホーム」・端末の戻る（右へ引いて戻るはやめた・User決定 2026-12-04）── -->
    <section
      v-show="!loading && tab === 'sessions'" :class="['sub', { leaving: leavingSub === 'sessions' }]" aria-label="品目・在庫">
      <header class="sub-h"><button type="button" class="sub-back" @click="closeSub">‹ ホーム</button><b>品目・在庫</b><span class="sub-sp" aria-hidden="true"></span></header>
      <div class="sub-body">
        <StockPage
          ref="stockRef"
          embedded
          :stocktake-open="!!activeSession"
          @open-master="pickItemFile"
          @start-session="startStockEmpty"
        >
          <template #top="{ empty }">
            <div class="home-top">
              <div v-if="error" class="home-err">{{ error }}</div>
            </div>
          </template>
        </StockPage>
      </div>
    </section>

    <!-- 業務（やること・予定・記録。以前の日誌・カレンダー） -->
    <section
      v-if="!loading && tab === 'calendar'" :class="['sub', { leaving: leavingSub === 'calendar' }]" aria-label="業務">
      <header class="sub-h"><button type="button" class="sub-back" @click="closeSub">‹ ホーム</button><b>業務</b><span class="sub-sp" aria-hidden="true"></span></header>
      <div class="sub-body">
        <JournalPage
          :active-session="activeSession"
          :active-order-session="activeOrderSession"
          :stock-count="_itemCount(activeSession)"
          :order-count="_itemCount(activeOrderSession)"
          @view-session="s => emit('viewSession', s)"
          @open-upgrade="r => emit('openUpgrade', r)"
          @resume="resume"
          @receive-order="receiveOrder"
        />
      </div>
    </section>

    <!-- ── レポート（在庫分析）。ホームのショートカットから重ねて開く（User決定 2026-11-27・以前はタブ）── -->
    <ManagerDashboard
      v-if="!loading && showReport && canSeeReport"
      :snapshots="dashboardSnapshots"
      :sessions="loading || error ? null : launcher.sessions.value"
      @close="showReport = false"
      @delete-orphan="onDeleteOrphan"
      @view-snapshot="openSnapshot"
      @fix-prices="openPriceCheck"
    />

    <HideManagePage v-if="!loading && showHidden" @close="showHidden = false" />

    <!-- ── 履歴（棚卸・発注／入出庫／済んだ業務）。メニューから重ねて開く（User決定 2026-11-29）── -->
    <HistoryHub
      v-if="!loading && showHistory"
      :initial-tab="historyTab"
      :discarded="discarded"
      :discard-remain="discardRemain"
      @restore="d => { showHistory = false; restoreAndResume(d) }"
      @close="showHistory = false"
      @pick-day="onHistoryDay"
      @view-session="s => emit('viewSession', s)"
      @open-upgrade="r => emit('openUpgrade', r)"
      @refresh="emit('calendarShown')"
    />

    <!-- ── 設定（データ管理を統合）。ホームのショートカットから重ねて開く（User決定 2026-11-27・以前はタブ）── -->
    <SettingsPage v-if="!loading && showSettings" @close="showSettings = false">
    <MasterManagePage
      embedded
      :unfinished-count="launcher.inProgressSessions.value.length + discarded.length"
      @clear-master="onClearMaster"
    >
      <template #extra>
        <div class="manage">
          <SettingsList part="top" @schedule="openSchedule" @order-base="_allowed('orderSettings') && (showOrderBase = true)" @routines="routinesOpen = true" @templates="templatesOpen = true" />
        </div>
      </template>
      <template #bottom>
        <div class="manage">
          <SettingsList part="bottom" @feedback="emit('openFeedback')" />
          <template v-if="otherActiveSessions.length">
            <div class="m-h">その他の未完了（古い）</div>
            <div v-for="s in otherActiveSessions" :key="s.id" class="m-old">
              <span>{{ _hm(s.startedAt) }} 開始 ・ {{ _itemCount(s) }}品目</span>
              <button type="button" class="m-old-btn" @click="resume(s)">再開</button>
              <button v-if="canDiscardSession(s)" type="button" class="m-old-btn ng" :disabled="deletingId === s.id" @click="askDiscard(s)">破棄</button>
            </div>
          </template>
          <p v-if="isAuthenticated" class="m-who">ログイン中：{{ currentStaff ? `${currentStaff.name}（${ROLE_LABELS[currentStaff.role]}）` : `${ownerName || 'オーナー'}（オーナー）` }}</p>
          <p v-if="isAuthenticated && currentStaff" class="m-who-note">アプリを開いている時間は、管理者から見えます</p>
          <button v-if="isAuthenticated" class="m-logout" type="button" @click="onLogout">ログアウト</button>
        </div>
      </template>
    </MasterManagePage>
    </SettingsPage>
    <StaffPage v-if="showStaff" @close="showStaff = false" />
    <!-- 取り込む・書き出す（ホームのカードから。管理から移した・2026-10-14） -->
    <DataPort ref="portRef" />
    <!-- 品目リストのファイル選択（品目が0件の画面から、その場で開く） -->
    <input
      ref="itemFileInput" type="file" class="item-file-input" hidden
      accept=".csv,.txt,.pdf,.xlsx,.xls,text/csv,text/comma-separated-values,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
      @change="onItemFile"
    />
    <Teleport to="body">
      <Transition name="toast">
        <div v-if="denyNote" class="toast" data-type="warning" role="status">{{ denyNote }}</div>
      </Transition>
    </Teleport>

    </div><!-- /.home-panels -->
    <PinChangeSheet v-if="pinPrompt" mode="upgrade" @close="laterPin" />


    <OrderScheduleModal v-if="showOrderSchedule" @close="showOrderSchedule = false" />
    <!-- 業務: ルーティンの一覧とチェック表（設定から・User決定 2026-11-07） -->
    <ChecklistsPage v-if="routinesOpen" @close="routinesOpen = false" @edit="cl => taskAdd = { editOf: cl }" @open-run="x => routineRun = x" @add="routinesOpen = false; taskAdd = {}" />
    <ChecklistRunSheet v-if="routineRun" :cl="routineRun.cl" :date="routineRun.date" :slot="routineRun.slot || ''" @close="routineRun = null" />
    <ChecklistTemplatesPage v-if="templatesOpen" @close="fromTemplates()" @use-checklist="t => fromTemplates({ checklist: t })" @use-template="t => fromTemplates({ template: t })" />
    <TaskDetailPage v-if="homeTask" :key="homeTask" :task-id="homeTask" @close="homeTask = null" />
    <ProgressSheet v-if="homeProg" :task="homeProg" @close="homeProg = null" @edit="x => { homeProg = null; taskAdd = { editTaskOf: x } }" />
    <TaskAddSheet v-if="taskAdd" :checklist="taskAdd.checklist || null" :template="taskAdd.template || null" :draft="taskAdd.draft || null" :edit-of="taskAdd.editOf || null" :edit-task-of="taskAdd.editTaskOf || null" @close="taskAdd = null" @templates="toTemplates" />
    <OrderBaseModal
      v-if="showOrderBase"
      :rows="orderBaseRows"
      :unit-of="unitOf"
      :assumptions="config.orderAssumptions ?? null"
      :interval-days="reorderHorizon"
      @save-assumptions="setOrderAssumptions"
      @set-reorder="(item, v) => setReorderPoint(item, v)"
      @close="showOrderBase = false"
    />


    <!-- ── 棚卸の開始シート ── -->
    <div v-if="sheet === 'stock'" class="sh-bg pt-fade" @click.self="closeSheet">
      <div class="sh pt-sheet" role="dialog" aria-modal="true" aria-label="棚卸を始める">
        <div class="sh-handle"></div>
        <!-- 中断中の棚卸がある：新しく始めずに再開を勧める（同時に1つ） -->
        <template v-if="activeSession">
          <div class="sh-t">中断中の棚卸があります</div>
          <div class="sh-s">{{ _hm(activeSession.startedAt) }} 開始 ・ {{ _itemCount(activeSession) }}品目入力済み</div>
          <button class="bb stock" type="button" @click="resume(activeSession)">▶︎<span>続きから再開</span></button>
          <div class="note">やめる場合は、棚卸の画面のごみ箱から破棄できます（始めた人と管理者だけ）。</div>
        </template>
        <!-- 同じ日の2回目 -->
        <template v-else-if="sameDay">
          <div class="sh-t">今日はもう棚卸をしています</div>
          <div class="sh-s">{{ _hm(sameDay.startedAt) }} 開始 ・ 完了済み</div>
          <div class="note blue">たいていは続きか数え直しです。続きから開くと、数量・変更履歴・時間がそのまま残ります。</div>
          <button class="bb stock" type="button" @click="resumeSameDay">↩︎<span>続きから開く<small>今日の棚卸を直す</small></span></button>
          <button class="bb" type="button" :disabled="startingKind === 'stock'" @click="startStock({ force: true })">＋<span>別の棚卸として新しく始める<small>本当に2回数える日だけ</small></span></button>
        </template>
        <!-- 品目がまだ無い（サンプルのまま） -->
        <template v-else-if="!hasOwnList">
          <div class="sh-t">品目がまだありません</div>
          <div class="sh-s">数えながら、その場で品目を登録できます。</div>
          <button class="bb stock" type="button" :disabled="startingKind === 'stock'" @click="startStockEmpty"><LineIcon name="users" /><span>数えながら登録して始める</span></button>
          <button class="bb" type="button" @click="closeSheet(); pickItemFile()"><LineIcon name="file" /><span>ファイルから品目を取り込む</span></button>
        </template>
        <template v-else>
          <div class="sh-t">棚卸を始める</div>
          <div class="sh-s">数えた数が、今の在庫として確定します。</div>
          <div class="info"><div>前回<b>{{ lastStock || 'まだありません' }}</b></div><div>数える品目<b>{{ itemCount }}</b></div></div>
          <button class="bb stock" type="button" :disabled="startingKind === 'stock'" @click="startStock()"><LineIcon name="user" /><span>ひとりで始める<small>この端末だけで数える</small></span></button>
          <button class="bb stock-soft" type="button" :disabled="startingKind === 'stock'" @click="startStock({ room: true })"><LineIcon name="users" /><span>招待して始める<small>QRを出して、スタッフのスマホをつなぐ</small></span></button>
          <!-- 破棄して24時間以内の棚卸は、ここから元に戻して続きから始める（ホームの上に帯を出さない・User決定 2026-10-04） -->
          <button
            v-for="d in discardedStock" :key="d.id" class="bb restore" type="button"
            :disabled="restoringId === d.id" @click="restoreAndResume(d)"
          >↩︎<span>{{ restoringId === d.id ? '戻しています…' : `破棄した棚卸を元に戻して始める（${discardRemain(d)}）` }}<small>{{ d.itemCount }}品目 ・ {{ _hm(d.startedAt) }} 開始</small></span></button>
        </template>
        <div v-if="error" class="home-err">{{ error }}</div>
      </div>
    </div>

    <!-- ── 発注の開始シート ── -->
    <div v-if="sheet === 'order'" class="sh-bg pt-fade" @click.self="closeSheet">
      <div class="sh pt-sheet" role="dialog" aria-modal="true" aria-label="発注を始める">
        <div class="sh-handle"></div>
        <template v-if="activeOrderSession">
          <div class="sh-t">中断中の発注があります</div>
          <div class="sh-s">{{ _hm(activeOrderSession.startedAt) }} 開始 ・ {{ _itemCount(activeOrderSession) }}品目</div>
          <button class="bb order" type="button" @click="resume(activeOrderSession)">▶︎<span>続きから再開</span></button>
          <div class="note">やめる場合は、発注の画面のごみ箱から破棄できます（始めた人と管理者だけ）。</div>
        </template>
        <template v-else>
          <div class="sh-t">発注を始める</div>
          <!-- 発注は確認・記録まで（仕入先へ送らない）。誤解すると実害が出るので、ここで1回はっきり言う -->
          <div class="note orange"><LineIcon name="note" /> <b>このアプリは発注内容の確認と記録までです。</b>仕入先へは送信されません。完了後に CSV やコピーで共有できます。</div>
          <div class="info">
            <div>要補充<b class="warn">{{ stockRef?.reorderCount ?? 0 }}品目</b></div>
            <div>今日の発注日<b>{{ todaySchedules.length ? todaySchedules.join('・') : 'なし' }}</b></div>
          </div>
          <button class="bb order" type="button" :disabled="startingKind === 'order'" @click="startOrder()"><LineIcon name="receipt" /><span>ひとりで始める</span></button>
          <button class="bb order-soft" type="button" :disabled="startingKind === 'order'" @click="startOrder({ room: true })"><LineIcon name="users" /><span>招待して発注する<small>QRを出して、スタッフのスマホをつなぐ</small></span></button>
          <button
            v-for="d in discardedOrder" :key="d.id" class="bb restore" type="button"
            :disabled="restoringId === d.id" @click="restoreAndResume(d)"
          >↩︎<span>{{ restoringId === d.id ? '戻しています…' : `破棄した発注を元に戻して始める（${discardRemain(d)}）` }}<small>{{ d.itemCount }}品目 ・ {{ _hm(d.startedAt) }} 開始</small></span></button>
        </template>
        <div v-if="error" class="home-err">{{ error }}</div>
      </div>
    </div>

    <!-- ── 破棄の確認 ── -->
    <div v-if="discardTarget" class="sh-bg pt-fade" @click.self="closeSheet">
      <div class="sh pt-sheet" role="alertdialog" aria-modal="true" :aria-label="`${discardKind}を破棄`">
        <div class="sh-handle"></div>
        <div class="sh-t ng">この{{ discardKind }}を破棄しますか？</div>
        <div class="note red">
          <b>入力済みの {{ _itemCount(discardTarget) }}品目</b>と変更履歴を破棄します。履歴カレンダーには残りません。<br>
          <b>24時間以内なら、ホームの「{{ discardKind }}」のボタンから元に戻して始められます。</b>過ぎると完全に消えます。
        </div>
        <div class="note blue">あとで続けるだけなら、破棄せずにそのまま置いておけます（「再開」で続きから）。</div>
        <div class="two">
          <button class="btn" type="button" @click="closeSheet">やめる</button>
          <button class="btn ng" type="button" :disabled="deletingId === discardTarget.id" @click="confirmDiscard">破棄する</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* ホームは画面の高さぴったりの枠（ページそのものはスクロールしない・User 2026-10-04）。
   下のタブはやめた（User決定 2026-11-28）。ホーム（HomeTop）はいつも下にあり、業務・在庫（.sub）はその上に重なる */
.home {
  position: relative; height: 100vh; height: var(--app-h, 100dvh); display: flex; flex-direction: column; overflow: hidden;
  background: var(--bg, #edf5f7);
}
.home-panels { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.home-panels > .top-panel { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
/* 業務・在庫。右から出て、右へ消える。transform は動いている間だけ（終われば付けない＝中の＋のボタンがずれない・2026-11-08）。
   この面は画面と同じ大きさなので、動いている間も＋のボタンの位置は変わらない */
.sub { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; background: var(--bg, #edf5f7);
  animation: pt-right var(--pt-dur) var(--pt-ease); }   /* 開閉の基準（style.css の動きの決まり・D-066） */
.sub.leaving { animation: pt-right-out var(--pt-out-dur) var(--pt-out-ease) forwards; }
@media (prefers-reduced-motion: reduce) { .sub, .sub.leaving { animation: none; } }
.sub-h { flex: none; display: flex; align-items: center; gap: 8px; padding: calc(10px + env(safe-area-inset-top, 0px)) 12px 10px;
  background: #fff; border-bottom: 1px solid #d6e6ea; }
.sub-back { width: 76px; text-align: left; border: none; background: none; font: inherit; font-size: 14px; font-weight: 800; color: var(--primary, #0e7490); cursor: pointer; padding: 4px 2px; }
.sub-h b { flex: 1; text-align: center; font-size: 16px; font-weight: 900; color: #12303a; }
.sub-sp { width: 76px; }
.sub-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; }
.sub-body > * { flex: 1 1 auto; min-height: 0; }
.home-top { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px 0; }
.home-err { font-size: 12.5px; color: #b91c1c; background: #fef2f2; border: 1px solid #fecaca; border-radius: 10px; padding: 8px 10px; }

.manage { padding: 0 0 12px; }
.m-h { font-size: 12px; font-weight: 800; color: #4c6a72; margin: 14px 2px 6px; }
.m-card {
  display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; font-family: inherit;
  background: #fff; border: 1px solid #d6e6ea; border-radius: 12px; padding: 12px 14px; margin-bottom: 8px;
  font-size: 20px; cursor: pointer;
}
.m-card span { flex: 1; font-size: 14.5px; font-weight: 800; color: #12303a; display: flex; flex-direction: column; gap: 2px; }
.m-card small { font-size: 11.5px; font-weight: 600; color: #4c6a72; }
.m-card i { font-style: normal; color: #587076; font-size: 18px; }
.m-old { display: flex; align-items: center; gap: 8px; background: #fff; border: 1px solid #d6e6ea; border-radius: 12px; padding: 10px 12px; margin-bottom: 8px; font-size: 12.5px; color: #1f3d45; }
.m-old span { flex: 1; }
.m-old-btn { border: 1.5px solid #bfd6dc; background: #fff; border-radius: 8px; padding: 5px 10px; font-weight: 800; font-size: 12px; cursor: pointer; }
.m-old-btn.ng { border-color: #fca5a5; color: #b91c1c; }
.m-who-note { margin: 4px 0 0; text-align: center; font-size: 11.5px; color: #587076; }
.m-who { margin: 20px 0 0; text-align: center; font-size: 12.5px; color: #4c6a72; }
.m-logout { display: block; margin: 24px auto 0; border: none; background: none; color: #dc2626; font-weight: 700; font-size: 14px; cursor: pointer; }

.sh-bg { position: fixed; inset: 0; z-index: 50; background: rgba(15, 23, 42, .45); display: flex; align-items: flex-end; justify-content: center; }
.sh { width: 100%; max-width: 600px; background: #fff; border-radius: 18px 18px 0 0; padding: 12px 16px calc(18px + env(safe-area-inset-bottom)); max-height: 90vh; overflow-y: auto; }
.sh-handle { width: 40px; height: 4px; border-radius: 2px; background: #bfd6dc; margin: 0 auto 12px; }
.sh-t { font-size: 18px; font-weight: 800; color: #12303a; }
.sh-t.ng { color: #b91c1c; }
.sh-s { font-size: 12.5px; color: #4c6a72; margin: 4px 0 12px; line-height: 1.5; }
.info { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px; }
.info div { background: #f6fafb; border: 1px solid #d6e6ea; border-radius: 10px; padding: 8px 10px; font-size: 11.5px; color: #4c6a72; font-weight: 700; }
.info b { display: block; font-size: 15px; color: #0b2229; margin-top: 2px; }
.info b.warn { color: #c2410c; }
.bb {
  display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; font-family: inherit;
  border-radius: 13px; padding: 13px 14px; margin-bottom: 9px; font-size: 22px; cursor: pointer;
  background: #fff; color: #1f3d45; border: 1.5px solid #bfd6dc;
}
.bb span { flex: 1; font-size: 15px; font-weight: 800; display: flex; flex-direction: column; gap: 2px; }
.bb small { font-size: 11.5px; font-weight: 600; opacity: .85; }
.bb:disabled { opacity: .6; cursor: default; }
.bb.stock { background: #0e7490; color: #fff; border-color: #0e7490; }
.bb.restore { border: 1.5px dashed #587076; background: #fff; color: #1f3d45; }
.bb.stock-soft { background: #ecfeff; color: #155e75; border-color: #67e8f9; }
.bb.order { background: #ea580c; color: #fff; border-color: #ea580c; }
.bb.order-soft { background: #fff7ed; color: #c2410c; border-color: #fdba74; }
.bb.ng { color: #b91c1c; border-color: #fca5a5; }

.note { border-radius: 10px; padding: 9px 11px; font-size: 12.5px; line-height: 1.6; margin-bottom: 12px; }
.note.orange { background: #fff7ed; border: 1px solid #fdba74; color: #9a3412; }
.note.blue { background: #ecfeff; border: 1px solid #67e8f9; color: #164e63; }
.note.red { background: #fef2f2; border: 1px solid #fca5a5; color: #7f1d1d; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.btn { border: 1.5px solid #bfd6dc; background: #edf5f7; color: #1f3d45; border-radius: 11px; padding: 13px 0; font-weight: 800; font-size: 15px; cursor: pointer; font-family: inherit; }
.btn.ng { background: #b91c1c; color: #fff; border-color: #b91c1c; }
</style>
