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
import { isAuthenticated, isAdmin, logout, canSeeReport } from '../composables/useAuth.js'
import PinChangeSheet from './PinChangeSheet.vue'
import SettingsList from './SettingsList.vue'
const StaffPage = defineAsyncComponent(() => import('./StaffPage.vue'))   // 開いたときに読む（PERF-01。レポートも）
import { staffPageOpen } from '../composables/staffNav.js'
import DataPort from './DataPort.vue'
import { useSessionLauncher } from '../composables/useSessionLauncher.js'
import { deleteSnapshotFromD1 } from '../composables/useStore.js'
import { useConfig } from '../composables/useConfig.js'
import { useHistory } from '../composables/useHistory.js'
import { settingsSection, showOrderSchedule, orderScheduleFocusId, pendingDiscardId, pendingDiscardConfirmed, pendingImportFile } from '../composables/appMenuState.js'
import SessionStartSheets from './SessionStartSheets.vue'
import HomeWorkSheets from './HomeWorkSheets.vue'
import SettingsAccountBlock from './SettingsAccountBlock.vue'
import { useDiscardedItems } from '../composables/useDiscardedItems'
import { usePinPrompt } from '../composables/usePinPrompt'
import { useDenyNote } from '../composables/useDenyNote'
import { useSessionSheets } from '../composables/useSessionSheets'
import { dayLabel, todayOrderOf, todaySchedulesOf } from '../utils/sessionDay'
import OrderScheduleModal from './OrderScheduleModal.vue'
import OrderBaseModal from './OrderBaseModal.vue'
import { useStockView } from '../composables/useStockView.js'
import StockPage from './StockPage.vue'
const ManagerDashboard = defineAsyncComponent(() => import('./ManagerDashboard.vue'))
import LoadingSpinner from './LoadingSpinner.vue'
import HomeTop from './HomeTop.vue'
import JournalPage, { openJournalDay, openJournalMonth, journalDayReq } from './JournalPage.vue'
import { taskById } from '../composables/useTasks.js'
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

const { config, itemCount, setEmptyList } = useConfig()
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
const { pinPrompt, laterPin } = usePinPrompt()
function openJournalCalendar() { openJournalMonth(); goTab('calendar') }
// ホームのカードを押したら、ホームの上にその詳細を開く（一覧を通さない・User 2026-12-06）
// （やること・進行中・ルーティン・追加・チェック表の画面は HomeWorkSheets.vue）
const workRef = ref(null)
const openHomeItem = r => workRef.value?.openItem(r)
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
// （今日のやることは出さない・User決定 2026-10-01）

// ── 前回の棚卸（開始シート）─────────────────────────────────
const lastStock = computed(() => {
  let best = null
  for (const s of completedSessions.value) {
    const t = new Date(launcher.stockAt(s))
    if (!Number.isNaN(t.getTime()) && (!best || t > best)) best = t
  }
  return best ? dayLabel(best) : null
})
// トップのショートカット: 今日が発注日か・いちばん早い締切
const todayOrder = computed(() => todayOrderOf(config.orderSchedules ?? [], new Date().getDay()))
const todaySchedules = computed(() => todaySchedulesOf(config.orderSchedules ?? [], new Date().getDay()))

// ── シート（棚卸・発注の開始・破棄の確認）→ useSessionSheets・SessionStartSheets.vue ──
const hasOwnList = computed(() => config.isCustom && itemCount.value > 0)
// できない操作は押した時点で止めて理由を出す → useDenyNote
const { denyNote, allowed: _allowed } = useDenyNote()
// 破棄したセッションの最中に手で足した品目は残さない。24時間は元に戻せるので端末に取っておく → useDiscardedItems
const { dropItemsOf, bringItemsBack } = useDiscardedItems()
const {
  sheet, sameDay, closeSheet, openStockSheet, openOrderSheet, startStock, startStockEmpty, resumeSameDay, startOrder,
  resume, askDiscard, confirmDiscard, discardNow: _discardNow, discardRemain, discardedStock, discardedOrder, restoreAndResume,
  discardTarget, discardKind,
} = useSessionSheets(launcher, {
  allowed: _allowed, setEmptyList, dropItemsOf, bringItemsBack,
  onStart: (s, kind, opts) => emit('startSession', s, kind, opts),
  onResume: s => emit('resumeSession', s),
  onDeleted: id => emit('deleteSession', id),
})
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

// ── 管理タブ ─────────────────────────────────────────────
// 発注の設定（以前は「仕入れ」ページの中。入出庫の画面を記録だけにしたため管理タブへ）
const { allItems, baseOf, unitOf, reorderHorizon } = useStockView()
const { setReorderPoint, setOrderAssumptions } = useConfig()
const showOrderBase = ref(false)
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
  registerRestorer('task', id => { if (id && taskById(id)) workRef.value?.openTask(id) }),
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
        @add="workRef?.openAdd({})"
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
          <SettingsList part="top" @schedule="openSchedule" @order-base="_allowed('orderSettings') && (showOrderBase = true)" @routines="workRef?.openRoutines()" @templates="workRef?.openTemplates()" />
        </div>
      </template>
      <template #bottom>
        <div class="manage">
          <SettingsList part="bottom" @feedback="emit('openFeedback')" />
          <SettingsAccountBlock :other-sessions="otherActiveSessions" :deleting-id="deletingId" :count-of="_itemCount" @resume="resume" @discard="askDiscard" @logout="onLogout" />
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
    <HomeWorkSheets ref="workRef" />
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


    <SessionStartSheets
      :sheet="sheet" :same-day="sameDay" :active-session="activeSession" :active-order-session="activeOrderSession"
      :discard-target="discardTarget" :discard-kind="discardKind" :has-own-list="hasOwnList" :last-stock="lastStock"
      :item-count="itemCount" :reorder-count="stockRef?.reorderCount ?? 0" :today-schedules="todaySchedules"
      :starting-kind="startingKind" :restoring-id="restoringId" :deleting-id="deletingId"
      :discarded-stock="discardedStock" :discarded-order="discardedOrder" :error="error"
      :count-of="_itemCount" :discard-remain="discardRemain"
      @close="closeSheet" @resume="resume" @resume-same-day="resumeSameDay" @start-stock="startStock" @start-stock-empty="startStockEmpty"
      @pick-item-file="pickItemFile" @start-order="startOrder" @restore="restoreAndResume" @confirm-discard="confirmDiscard"
    />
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
.m-card {
  display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; font-family: inherit;
  background: #fff; border: 1px solid #d6e6ea; border-radius: 12px; padding: 12px 14px; margin-bottom: 8px;
  font-size: 20px; cursor: pointer;
}
.m-card span { flex: 1; font-size: 14.5px; font-weight: 800; color: #12303a; display: flex; flex-direction: column; gap: 2px; }
.m-card small { font-size: 11.5px; font-weight: 600; color: #4c6a72; }
.m-card i { font-style: normal; color: #587076; font-size: 18px; }
</style>
