<script setup lang="ts">
import LineIcon from './components/LineIcon.vue'
import FeedbackPrompts from './components/FeedbackPrompts.vue'
import ChatNotifBanner from './components/ChatNotifBanner.vue'
import OnboardingGuide from './components/OnboardingGuide.vue'
import CsvExportConfirm from './components/CsvExportConfirm.vue'
import { ref, computed, defineAsyncComponent } from 'vue'
import type { Ref } from 'vue'
import { useRegisterSW } from 'virtual:pwa-register/vue'
import { useInventory } from './composables/useInventory.js'
import { useActiveTimer } from './composables/useActiveTimer.js'
import { useSync } from './composables/useSync.js'
import {
  shopCode,
  saveState,
  pendingCount, rejectedSaves,
} from './composables/useStore.js'
import { setTaskNoticeCallback } from './composables/useTasks.js'
import { isAuthenticated } from './composables/useAuth.js'
import { useSession } from './composables/useSession.js'
const SettingsModal = defineAsyncComponent(() => import('./components/SettingsModal.vue'))   // 開いたときに読む（PERF-01。下の2つも）
import DeleteAccountModal from './components/DeleteAccountModal.vue'
import DeleteAccountPage from './components/DeleteAccountPage.vue'
import AiConnectPage from './components/AiConnectPage.vue'
const AiMenuPage = defineAsyncComponent(() => import('./components/AiMenuPage.vue'))   // メニューの「AI とつなぐ」。開いたときに読む
import { aiMenuOpen } from './composables/aiMenu.js'
import StartupSplash from './components/StartupSplash.vue'
const SyncModal = defineAsyncComponent(() => import('./components/SyncModal.vue'))
import ChatModal from './components/ChatModal.vue'
import LandingPage from './components/LandingPage.vue'
import AuthPage from './components/AuthPage.vue'
import OrderExportSheet from './components/OrderExportSheet.vue'
import StocktakeDoneSheet from './components/StocktakeDoneSheet.vue'
import OrderUndecidedSheet from './components/OrderUndecidedSheet.vue'
import ConfirmSheet from './components/ConfirmSheet.vue'
import GuestDoneView from './components/GuestDoneView.vue'
import { confirmState as askState } from './composables/askConfirm.js'
import StaffJoinPage from './components/StaffJoinPage.vue'
import { openJournalDay } from './components/JournalPage.vue'
import SessionListPage, { _persistedTab as homeTab, _showDashboard as dashboardOpen, _showSettings as settingsOpen, _showHistory as historyOpen, _showOrders as ordersOpen } from './components/SessionListPage.vue'
const AxisAssignFocus = defineAsyncComponent(() => import('./components/AxisAssignFocus.vue'))
import HistoryCalendarPage from './components/HistoryCalendarPage.vue'
import ConnectionBanner from './components/ConnectionBanner.vue'
import BusyOverlay from './components/BusyOverlay.vue'
import { isOnline } from './composables/useConnectivity.js'
import { settingsSection, showAxisAssign, axisAssignInitial, axisAssignUnassigned, showDeleteAccount } from './composables/appMenuState.js'
import { registerRestorer } from './composables/nav.js'
import { useBackButton } from './composables/useBackButton.js'
import { useViewIn } from './composables/useViewIn.js'
import { useConfigSave } from './composables/useConfigSave.js'
import { useStoreData } from './composables/useStoreData.js'
import { useInviteJoin } from './composables/useInviteJoin.js'
import { useBoot } from './composables/useBoot.js'
import { useOrderSupport } from './composables/useOrderSupport.js'
import { useAppNavigate } from './composables/useAppNavigate.js'
import { useEntryFlow } from './composables/useEntryFlow.js'
import { useSessionFlow } from './composables/useSessionFlow.js'
import ExitConfirmSheet from './components/ExitConfirmSheet.vue'
import NameModal from './components/NameModal.vue'
import SessionScreen from './components/SessionScreen.vue'
import { useInventorySync } from './composables/useInventorySync.js'
import {
  sessionMode, confirmState, candidateState,
  showBarcode, lastBarcode, resetSessionScreenState,
} from './composables/sessionScreenState.js'
import { useLayerWhile } from './composables/useEscapeKey.js'
import { useToast } from './composables/useToast.js'
import SessionDetailPage from './components/SessionDetailPage.vue'
import GuestResultView from './components/GuestResultView.vue'
import UpgradeModal from './components/UpgradeModal.vue'
import BarcodeScanner from './components/BarcodeScanner.vue'
import MemberHistoryModal from './components/MemberHistoryModal.vue'
import DesktopNav from './components/DesktopNav.vue'
import { useDesktopShell } from './composables/useDesktopShell.js'
import { isProReviewEnvironment } from './utils/planLimits.js'
import { isTwaApp } from './utils/appMode.js'

// 棚卸・発注の画面が分け合う状態は App を開くたびに初めの値へ戻す（モジュールに置いたので、前に開いた App の値が残らないように）
resetSessionScreenState()

// ── Toast（composables/useToast.js）────────────────────────────────────────────
const { toastMsg, toastType, toastShow, showToast } = useToast()

// ── PWA 更新検知 ───────────────────────────────────────────────────────────────
const { needRefresh, updateServiceWorker } = useRegisterSW({ immediate: true })
const proReviewBuild = isProReviewEnvironment()

// ── Inventory ──────────────────────────────────────────────────────────────────
const {
  filledCount,
  isCompleted,
} = useInventory()

// ── 発注の支え: 前回の在庫の繰り越し・発注なし・補充の目標・下書きの復元（composables/useOrderSupport.js）──
const {
  _ORDER_NONE_PREFIX, carriedStock, _offerCarryStock, _orderUndecided, _setOrderNone, _orderId, _todayStr, _replenishFor,
  _restoreOrderDraft,
} = useOrderSupport({ _ask: (...a: Parameters<typeof _ask>) => _ask(...a) })


// ── 稼働時間タイマー（アイドル5分で一時停止し、棚卸の実働時間のみ計測）──────────
const activeTimer = useActiveTimer()
function markActivity() { if (currentView.value === 'session') activeTimer.mark() }

// ── 画面管理 ───────────────────────────────────────────────────────────────────
// 'landing' | 'auth' | 'sessions' | 'session' | 'session-detail' | 'guest-result'
const currentView   = ref('landing')
const detailSnapshot: Ref<Record<string, unknown> | null> = ref(null)
// 詳細を開いたセッション行（D1）。開始・終了時刻はここにしか無く、レポートの
// 所要時間（ルームを開いてから終了するまで）に要る。スナップショットへは混ぜない
// ＝ 端末の記録の正本を、表示のために書き換えない。
const detailSession: Ref<{ importBatchId?: unknown, startedAt?: string | null, endedAt?: string | null } | null> = ref(null)
// 履歴詳細を開いた画面（一覧 or 履歴カレンダー）。戻るで元の画面へ返す。
const detailReturnView = ref('sessions')
// 取込で作った過去棚卸はルームを開いていない（startedAt は実施日の0時、endedAt は
// 取り込んだ時刻）。その差を所要時間として渡すと嘘の数字になるので渡さない。
const detailSessionSpan = computed(() => {
  const s = detailSession.value
  if (!s || s.importBatchId) return { startedAt: '', endedAt: '' }
  return { startedAt: s.startedAt ?? '', endedAt: s.endedAt ?? '' }
})
// 完了後ゲスト閲覧（読み取り専用結果ビュー）
const guestResult: Ref<Record<string, unknown> | null> = ref(null)   // 結果スナップショット（null = エラー表示）
const guestResultError = ref('')
// セッションライフサイクル（D1 状態遷移はすべて useSession 経由）
const { pendingSession, restore: restorePendingSession } = useSession()

// ── 完了セッションの NEW バッジ ───────────────────────────────────────────────
const newSessionId: Ref<string | null> = ref(null)
let _newSessionTimer: ReturnType<typeof setTimeout> | undefined
function _setNewSession(id: string) {
  newSessionId.value = id
  clearTimeout(_newSessionTimer)
  _newSessionTimer = setTimeout(() => { newSessionId.value = null }, 60000)
}

// ── 招待リンクから入る（composables/useInviteJoin.js）────────────────────────────────
const {
  showNameModal, pendingName, pendingNameError,
  _askNameAndJoin, _enterStoreLink, onLeaveGuestResult, onConfirmName, onCancelNameModal,
} = useInviteJoin({ currentView, guestResult, guestResultError, openUpgrade, showToast })


// ── 店のデータを D1 から読む（composables/useStoreData.js）──────────────────────────
const { _syncHistoryFromD1, _pushSnapshot, _startSessionView, _pullAccountConfig, _loadOrderData, _pullMovements } = useStoreData({
  currentView, pendingSession, homeTab, _adoptConfigFromD1: (...a: Parameters<typeof _adoptConfigFromD1>) => _adoptConfigFromD1(...a),
})

// ── 入口・ログインの後・スタッフの参加・アカウント削除の後（composables/useEntryFlow.js）──────────
const { onLandingStarted, onAuthDone, staffJoinToken, onStaffJoined, onAccountDeleted } = useEntryFlow({
  currentView, showToast, _askNameAndJoin, _startSessionView, _pullAccountConfig,
})

// 再読み込みの前に開いていた画面（nav.js の履歴）。'view:session' なら棚卸へ、それ以外はホームから開き直す。
// 履歴に印が無い（アプリを開いた直後）ときは、進行中の棚卸へ戻す（以前どおり）
const _bootKeys = (() => { try { const st = history.state; return st?.pt === 2 && Array.isArray(st.keys) ? st.keys : null } catch (_) { return null } })()

// ── 画面の行き来: 独立ページ・戻る・下のナビ・サイドナビ（composables/useAppNavigate.js）──────────
const { openPage, onPageBack, onHistoryPickDay, onDesktopNavigate } = useAppNavigate({
  currentView, homeTab, settingsOpen, _loadOrderData, _pullMovements, openJournalDay,
  _blockedByCompletion: (...a: Parameters<typeof _blockedByCompletion>) => _blockedByCompletion(...a),
  onGoHome: (...a: Parameters<typeof onGoHome>) => onGoHome(...a), onSessionResume: (...a: Parameters<typeof onSessionResume>) => onSessionResume(...a),
})


// ── Settings / History / Sync modal ────────────────────────────────────────────
const showSync          = ref(false)
const showUpgrade       = ref(false)
const upgradeReason     = ref('')
// ゲスト: 非表示の承認待ち { requestId, name }。追加申請とは別枠にする
// （品目を足しながら別の品目の非表示も頼める。片方が片方を塞ぐ理由が無い）。
// ゲストが出した非表示の申請（承認待ち）。何件でも続けて出せる（User 2026-10-01。以前は1件ずつ）
const practiceMode      = ref(false)  // 練習モード（履歴に残さない）
const inventoryTableRef = ref(null)

function openUpgrade(reason = '') {
  upgradeReason.value = reason
  showUpgrade.value   = true
}



// ── Sync ───────────────────────────────────────────────────────────────────────
const { state: syncState, isActive: syncActive, isHost: syncIsHost, participantList, auditLog } = useSync()

// ── デスクトップの外枠（composables/useDesktopShell.js）────────────────────────────
const { showDesktopNav } = useDesktopShell({ currentView, isAuthenticated })

// メイン画面の目立つ「ルームを作成」CTA から呼ぶ。
// SyncModal の作成フロー（セッション開始＝isActive 設定・QR生成・再接続判定）を
// そのまま再利用するため、autoCreate フラグを立ててモーダルを開く。
// ※ createRoom() を直接呼ぶと session_start が走らず、ゲストが
//   「セッションが開始されていません」で弾かれるため必ずこの経路を通す。
const syncAutoCreate = ref(false)
// 店のセッションはいつもルームに載る（_autoRoom）。まだ自分しかいない間は、ひとりのときの見た目のまま
// （「招待する」を出し、同期の帯は出さない）。誰かが入ったら帯に切り替わる
const soloRoom = computed(() => syncActive.value && syncIsHost.value && syncState.isConnected
  && participantList.value.length <= 1 && !auditLog.some(e => e.enteredById && !_isMyEntry(e)))
function onCreateRoomFromMain() {
  if (syncActive.value) { showSync.value = true; return }
  if (!shopCode.value) { showToast('招待するには店舗の登録が必要です', 3500, 'warning'); return }
  syncAutoCreate.value = true
  showSync.value = true
}

// ── あとで数える 一覧 ──────────────────────────────────────────────────────────
const recountOpen  = ref(false)

// ── 在庫の記録と同期の受け口（composables/useInventorySync.js）──────────────────────
const { _localAudit, onToggleRecountFlag, onItemNote } = useInventorySync({
  syncActive, syncIsHost, syncState, pendingSession, showToast, markActivity,
})

// ── 品目リストの保存と受け取り（composables/useConfigSave.js）──────────────────────
const { _configPayload, _adoptConfigFromD1, _persistConfigToD1, queueConfigSave } = useConfigSave({ syncActive, syncIsHost, showToast })
// やることの保存で、他の人の変更とぶつかった・消されていたときに下の帯で知らせる（SYNC-1）
setTaskNoticeCallback((m: string) => showToast(m, 3500, 'warning'))

// URL パラメータ ?room=CODE / ?store=CODE があれば自動参加（ホーム画面をスキップ）
// ConnectionBanner の表示条件と対で保つ（本文をバナー分だけ下げるため）。
const _bannerActive = computed(() =>
  !isOnline.value || saveState.value === 'pending' || pendingCount.value > 0 || rejectedSaves.value.length > 0
)

// セッションの種類（sessionMode）は composables/sessionScreenState.js
// セッション種別に応じた主語（棚卸/発注）。UI文言・確認・トーストで共用。
const actNoun = computed(() => sessionMode.value === 'order' ? '発注' : '棚卸')

// ── 起動（composables/useBoot.js）──────────────────────────────────────────────
const { showSplash, bootReady, bootProgress } = useBoot({
  currentView, pendingSession, restorePendingSession, _bootKeys, setStaffJoinToken: (v: typeof staffJoinToken.value) => { staffJoinToken.value = v }, showToast,
  _askNameAndJoin, _enterStoreLink, _adoptConfigFromD1, _syncHistoryFromD1, _pullMovements, _loadOrderData,
  _restoreDraftAudit: (...a: Parameters<typeof _restoreDraftAudit>) => _restoreDraftAudit(...a),
  _restoreAuditFromD1: (...a: Parameters<typeof _restoreAuditFromD1>) => _restoreAuditFromD1(...a),
  _restoreInventoryFromD1: (...a: Parameters<typeof _restoreInventoryFromD1>) => _restoreInventoryFromD1(...a), _restoreOrderDraft,
})


// 画面の移り変わりは右から入る（composables/useViewIn.js・D-066）
const viewIn = useViewIn(currentView)

// ── 端末・ブラウザの戻ると終了の確認（composables/useBackButton.js）─────────────────
const { showExitConfirm, onCancelExit, onConfirmExit } = useBackButton({ showToast })

// ── 棚卸・発注の流れの組み立て（数量の確認・完了・離れる・始める・表と品目の操作・棚卸の画面へ渡す。composables/useSessionFlow.ts）──
const {
  _ask, _blockedByCompletion, _isMyEntry, _restoreAuditFromD1, _restoreDraftAudit, _restoreInventoryFromD1,
  chatNotifBanner, conflictOpen, csvExport, detailCanReopen, feedbackPrompts, guestDone, inputLocked,
  memberHistoryTarget, onBarcodeScanned, onCancelCandidate, onCancelConfirm, onClearMaster, onDeleteSession,
  onGoHome, onHideItem, onHideItems, onMemberHistoryEdit, onNoOpenStock, onReopenSession, onRestoreInventory,
  onSessionResume, onSessionStart, onStartPractice, onStockDoneDetail, onSyncNewSession, onUnhideItem, onUnhideItems,
  onViewSession, openFeedback, openMemberHistory, orderExport, showChat, stockDone, undecidedAsk,
} = useSessionFlow({
  homeTab, dashboardOpen, settingsOpen, historyOpen, ordersOpen,
  _ORDER_NONE_PREFIX, _configPayload, _loadOrderData, _localAudit, _offerCarryStock, _orderId, _orderUndecided,
  _persistConfigToD1, _pushSnapshot, _replenishFor, _restoreOrderDraft, _setNewSession, _setOrderNone,
  _startSessionView, _todayStr, actNoun, activeTimer, carriedStock, currentView, detailReturnView, detailSession,
  detailSnapshot, inventoryTableRef, markActivity, onCreateRoomFromMain, onItemNote, onToggleRecountFlag,
  openUpgrade, practiceMode, queueConfigSave, recountOpen, showSync, showToast, soloRoom,
})

// ── App の層（nav.js）──────────────────────────────────────────────────────────
// 開いた順に戻る。部品の中で useEscapeKey を持つもの（チャット・ルーム・バーコード・アップグレード・
// 設定の各項目・メンバーの履歴・発注の予定・アカウント削除）はその部品が積むので、ここでは積まない。
// 名前のある層（'view:…'）は再読み込みで開き直す。
useLayerWhile(() => currentView.value === 'session', () => onGoHome(), { key: 'view:session' })
useLayerWhile(() => currentView.value === 'history', () => onPageBack(), { key: 'view:history' })
useLayerWhile(() => currentView.value === 'session-detail', () => { currentView.value = detailReturnView.value })
useLayerWhile(() => currentView.value === 'guest-result', () => onLeaveGuestResult())
useLayerWhile(() => currentView.value === 'auth', () => { currentView.value = 'landing' })
useLayerWhile(() => currentView.value === 'sessions' && !isAuthenticated.value, () => { currentView.value = 'landing' })
useLayerWhile(() => showAxisAssign.value, () => { showAxisAssign.value = false })
useLayerWhile(() => recountOpen.value, () => { recountOpen.value = false })
useLayerWhile(() => conflictOpen.value, () => { conflictOpen.value = false })
useLayerWhile(() => confirmState.value, () => onCancelConfirm())
useLayerWhile(() => candidateState.value, () => onCancelCandidate())
useLayerWhile(() => showNameModal.value, () => { showNameModal.value = false })
registerRestorer('view', (v: string) => { if (v === 'history' && isAuthenticated.value) openPage('history') })

</script>

<template>
  <div id="app" :class="{ 'pt-view-in': viewIn, 'has-banner': _bannerActive, 'theme-order': sessionMode === 'order' && currentView === 'session' }">

    <StartupSplash v-if="showSplash" :ready="bootReady" :progress="bootProgress" @done="showSplash = false" />
    <ConnectionBanner />

    <!-- ── デスクトップ用サイドナビ（1024px 以上・ログイン済みのアプリ内画面のみ）── -->
    <DesktopNav
      v-if="showDesktopNav"
      :current-view="currentView"
      :has-live-session="!!pendingSession"
      :practice-mode="practiceMode"
      :session-mode="sessionMode"
      :sync-active="syncActive"
      :sync-connected="!!syncState.isConnected"
      :sync-room-code="syncState.roomCode ?? ''"
      :participant-count="participantList.length"
      :is-guest="syncActive && !syncIsHost"
      @navigate="onDesktopNavigate"
      @open-sync="showSync = true"
      @open-feedback="openFeedback"
    />

    <div v-if="proReviewBuild" class="pro-review-badge" role="status">
      PRO REVIEW · テストデータ
    </div>

    <!-- ── スタッフの招待から参加（段 2-1） ── -->
    <StaffJoinPage
      v-if="currentView === 'staff-join'"
      :token="staffJoinToken"
      @done="onStaffJoined"
      @cancel="currentView = 'auth'"
    />

    <!-- ── 認証ページ ── -->
    <AuthPage
      v-else-if="currentView === 'auth'"
      @done="onAuthDone"
    />

    <!-- ── セッション一覧 ── -->
    <SessionListPage
      v-else-if="currentView === 'sessions'"
      :live-item-count="filledCount"
      :live-session-id="pendingSession?.id ?? null"
      :new-session-id="newSessionId"
      @start-session="onSessionStart"
      @start-practice="onStartPractice"
      @resume-session="onSessionResume"
      @calendar-shown="() => { _loadOrderData(); _pullMovements() }"
      @delete-session="onDeleteSession"
      @no-open-stock="onNoOpenStock"
      @back="currentView = 'landing'"
      @open-settings="settingsSection = 'import'"
      @open-master="openPage('master')"
      @open-feedback="openFeedback"
      @view-session="onViewSession"
      @open-upgrade="reason => openUpgrade(reason)"
      @clear-master="onClearMaster"
    />


    <!-- ── 履歴カレンダー（独立した画面・レポートの一番上から）── -->
    <HistoryCalendarPage
      v-else-if="currentView === 'history'"
      @back="onPageBack"
      @view-session="onViewSession"
      @open-upgrade="reason => openUpgrade(reason)"
      @pick-day="onHistoryPickDay"
    />


    <!-- ── セッション詳細（完了済み） ── -->
    <SessionDetailPage
      v-else-if="currentView === 'session-detail' && detailSnapshot"
      :snapshot="detailSnapshot"
      :is-host="!syncActive || syncIsHost"
      :shop-code="shopCode"
      :started-at="detailSessionSpan.startedAt"
      :ended-at="detailSessionSpan.endedAt"
      :can-reopen="detailCanReopen"
      @back="currentView = detailReturnView"
      @reopen="onReopenSession"
    />

    <!-- 下部ナビはやめた（User決定 2026-11-28）。入出庫・棚卸の詳細・履歴は各画面の「‹ 戻る」でホームへ -->

    <!-- ── 完了後ゲスト閲覧（読み取り専用・金額なし） ── -->
    <GuestResultView
      v-if="currentView === 'guest-result'"
      :result="guestResult"
      :error-message="guestResultError"
      @home="onLeaveGuestResult"
    />

    <!-- ── 公開Web アカウント削除申請（?delete-account） ── -->
    <DeleteAccountPage v-else-if="currentView === 'delete-account'" />

    <!-- ── AI とつなぐ（?ai-connect・OAuth の「許可する」） ── -->
    <AiConnectPage v-else-if="currentView === 'ai-connect'" />

    <!-- ── ランディング ── -->
    <LandingPage v-else-if="currentView === 'landing'" @started="onLandingStarted" />

    <!-- ── セッション ── -->
    <!-- ── 棚卸・発注の画面（components/SessionScreen.vue。App の値と関数は provide で渡す） ── -->
    <SessionScreen v-if="currentView === 'session'" />

    <!-- 未入力・数量0品目の確認（棚卸の画面にいる間だけ）-->
    <CsvExportConfirm ref="csvExport" :active="currentView === 'session'" @saved="showToast('CSVを保存しました', 2600, 'success')" />

    <!-- 終了確認。戻るで最後の1枚まで来たときだけ出る -->
    <ExitConfirmSheet v-if="showExitConfirm" @cancel="onCancelExit" @confirm="onConfirmExit" />

    <!-- 名前設定モーダル（ルーム参加前） -->
    <NameModal
      v-if="showNameModal"
      v-model:name="pendingName"
      v-model:error="pendingNameError"
      @confirm="onConfirmName"
      @cancel="onCancelNameModal"
    />

    <!-- ── グローバルモーダル（どの画面からでも開ける） ── -->
    <SettingsModal  v-if="settingsSection" :section="settingsSection" :is-guest="syncActive && !syncIsHost" :can-restore="currentView === 'session'" @close="settingsSection = null" @open-upgrade="reason => openUpgrade(reason)" @restore-inventory="onRestoreInventory" />
    <OrderExportSheet v-if="orderExport" :order="orderExport" title="発注を業者へ送る" @close="orderExport = null" />
    <AiMenuPage v-if="aiMenuOpen" @close="aiMenuOpen = false" />
    <ConfirmSheet v-if="askState" />
    <GuestDoneView v-if="guestDone" :noun="guestDone.noun" :name="guestDone.name" :count="guestDone.count" @close="guestDone = null" />
    <OrderUndecidedSheet v-if="undecidedAsk" :items="undecidedAsk.items" :stock-only="undecidedAsk.stockOnly" :closes-room="undecidedAsk.closesRoom" @ok="undecidedAsk.resolve(true)" @cancel="undecidedAsk.resolve(false)" />
    <StocktakeDoneSheet v-if="stockDone" :snapshot="stockDone.snapshot" :prev="stockDone.prev" @close="stockDone = null" @detail="onStockDoneDetail" />
    <DeleteAccountModal v-if="showDeleteAccount" @close="showDeleteAccount = false" @deleted="onAccountDeleted" />
    <AxisAssignFocus
      v-if="showAxisAssign"
      :initial-axis="axisAssignInitial"
      :start-unassigned="axisAssignUnassigned"
      @close="showAxisAssign = false; axisAssignUnassigned = false"
      @hide-item="onHideItem"
      @unhide-item="onUnhideItem"
      @hide-items="onHideItems"
      @unhide-items="onUnhideItems"
    />
    <SyncModal      v-if="showSync"     :is-inventory-completed="isCompleted" :auto-create="syncAutoCreate" :room-type="sessionMode === 'order' ? 'order' : 'stock'" @close="showSync = false; syncAutoCreate = false" @newSession="onSyncNewSession" @view-member="openMemberHistory" />
    <MemberHistoryModal v-if="memberHistoryTarget" :participant="memberHistoryTarget" :audit-log="auditLog" :editable="!inputLocked" @edit-item="onMemberHistoryEdit" @close="memberHistoryTarget = null" />
    <ChatModal      v-if="showChat"     @close="showChat = false" />
    <UpgradeModal         v-if="showUpgrade"    :reason="upgradeReason" :twa-mode="isTwaApp()" @close="showUpgrade = false" />
    <BarcodeScanner       v-if="showBarcode"    :recent-code="lastBarcode" @scanned="onBarcodeScanned" @close="showBarcode = false; lastBarcode = ''" />

    <ChatNotifBanner ref="chatNotifBanner" />

    <!-- PWA 更新バナー -->
    <Transition name="pwa-banner">
      <div v-if="needRefresh" class="pwa-update-banner">
        <span class="pwa-banner-text"><LineIcon name="refresh" /> 新しいバージョンがあります</span>
        <button class="pwa-banner-btn" @click="updateServiceWorker()">今すぐ更新</button>
      </div>
    </Transition>


    <!-- トースト（画面の上・弾むように出る）-->
    <Transition name="toast">
      <div v-if="toastShow" class="toast" :data-type="toastType">{{ toastMsg }}</div>
    </Transition>

    <!-- 初回の使い方（棚卸の画面にいる間だけ）-->
    <OnboardingGuide :view="currentView" :mode="sessionMode" />

    <!-- フィードバック -->
    <FeedbackPrompts ref="feedbackPrompts" />

    <!-- 取込・書き出し・読み込みのあいだの表示。どの画面・どのモーダルの中から始めても
         ここ1つが受けるので、経路ごとに旗を立てずに済む（立て忘れが起きない）。 -->
    <BusyOverlay />

  </div>
</template>

<style scoped>
.pro-review-badge {
  position: fixed;
  top: 8px;
  left: 50%;
  z-index: 10020;
  transform: translateX(-50%);
  padding: 5px 10px;
  border: 1px solid #f59e0b;
  border-radius: 999px;
  background: #fffbeb;
  color: #92400e;
  box-shadow: 0 2px 8px rgb(15 23 42 / 18%);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: .04em;
  pointer-events: none;
}

/* ── バーコード未登録ヒント ── */


</style>
