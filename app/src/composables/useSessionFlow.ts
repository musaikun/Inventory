// 棚卸・発注の流れの組み立て: 数量の確認・下書きと D1 への保存・完了・画面を離れる・ルームの終わり・始める／再開する・
// 表と品目の操作・チャットとルームの知らせ・棚卸の画面へ渡す（App.vue の setup から順番を変えずに移した・TS-001 段階A）。
// watch の登録の順番は App の中にあったときと同じ（この関数は App の setup の同じ位置で呼ぶ）
//
// 型（TS-001 段階3・App 側 4b）: 棚卸の画面へ渡す形（SessionScreenContext）をここで確かめる。中で使う部品（use*）はまだ JS なので、
// 部品の引数と戻り値は JS からの推論の型（引数は確かめていない）。App から受けるもの（SessionFlowDeps）は、
// 画面へそのまま渡すものは画面の型と同じ、ここでは部品へ渡すだけのものは呼ばれ方を書いた（部品が TS になるときに確かめる）。
import { ref, computed, watch, watchEffect } from 'vue'
import type { Ref } from 'vue'
import { useConfig, setItemAddSession } from './useConfig.js'
import { useInventory } from './useInventory.js'
import { useSession } from './useSession.js'
import { useSync, broadcastConfig, broadcastUndone, lockedIngredients, markMessagesRead } from './useSync.js'
import { shopCode, updateActiveRoomInD1 } from './useStore.js'
import { askConfirm, answerConfirm } from './askConfirm.js'
import { confirmState, candidateState, itemForm, pendingGuestRequest, searchText, searchStatus } from './sessionScreenState.js'
import { provideSessionScreen } from './sessionScreenContext.js'
import type { SessionScreenContext } from './sessionScreenContext.js'
import type { useActiveTimer } from './useActiveTimer.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { localDateKey } from '../utils/localDate.js'
import { useDraft } from './useDraft.js'
import { useSessionDelete } from './useSessionDelete.js'
import { useInventoryPersist } from './useInventoryPersist.js'
import { useSessionClock } from './useSessionClock.js'
import { useRoomNotices } from './useRoomNotices.js'
import { useItemSearch } from './useItemSearch.js'
import { useSessionItemForm } from './useSessionItemForm.js'
import { useOrderSync } from './useOrderSync.js'
import { useQuantityConfirm } from './useQuantityConfirm.js'
import { useMemberHistory } from './useMemberHistory.js'
import { useExternalInput } from './useExternalInput.js'
import { useCompletion } from './useCompletion.js'
import { useLeaveSession } from './useLeaveSession.js'
import { useRoomLifecycle } from './useRoomLifecycle.js'
import { useSessionStart } from './useSessionStart.js'
import { useTableActions } from './useTableActions.js'
import { useItemEdit } from './useItemEdit.js'

/** 画面へそのまま渡すもの（形は棚卸の画面の型） */
type ScreenDeps = Pick<SessionScreenContext,
  '_todayStr' | 'actNoun' | 'carriedStock' | 'practiceMode' | 'recountOpen' | 'showSync' | 'showToast' | 'soloRoom' |
  'inventoryTableRef' | 'onCreateRoomFromMain' | 'onItemNote' | 'onToggleRecountFlag'>

/** App から受けるもの */
export interface SessionFlowDeps extends ScreenDeps {
  /** ホームのタブとメニューの開閉（components/SessionListPage.vue） */
  homeTab: Ref<string>
  dashboardOpen: Ref<boolean>
  settingsOpen: Ref<boolean>
  historyOpen: Ref<boolean>
  ordersOpen: Ref<boolean>
  /** 今の画面（'landing'・'session'・'history' など）と、詳細から戻る先 */
  currentView: Ref<string>
  detailReturnView: Ref<string>
  /** 完了した棚卸の詳細（中身は useCompletion・useSessionStart が読む） */
  detailSession: Ref<unknown>
  detailSnapshot: Ref<unknown>
  activeTimer: ReturnType<typeof useActiveTimer>
  markActivity: () => void
  openUpgrade: (reason?: string) => void
  queueConfigSave: (code?: string) => void
  /** 発注 */
  _ORDER_NONE_PREFIX: string
  _orderId: () => string
  _orderUndecided: () => string[]
  _setOrderNone: (item: string, on: boolean) => void
  _replenishFor: (item: string) => unknown
  _restoreOrderDraft: () => void
  _loadOrderData: () => Promise<unknown>
  _offerCarryStock: () => Promise<unknown>
  /** 設定と記録 */
  _configPayload: () => unknown
  _persistConfigToD1: () => unknown
  _localAudit: (ingredient: string, action: string, delta: unknown, totalQty: unknown, unit: unknown) => void
  _pushSnapshot: (snap: unknown) => Promise<unknown>
  _setNewSession: (id: string) => void
  _startSessionView: (opts?: { loadConfig?: boolean }) => Promise<unknown>
}

/** 品目マスタの一括削除の後片付け（SessionListPage が渡す） */
interface ClearMasterOpts {
  /** サーバーで消した、完了していない棚卸・発注の ID */
  purgedIds?: unknown
  /** 分け方（軸）も消した */
  resetAssignments?: unknown
}

/** 先の段から呼ぶ、後の段で作る関数 */
interface FlowForward {
  openConfirm: ReturnType<typeof useQuantityConfirm>['openConfirm']
  onCancelConfirm: ReturnType<typeof useQuantityConfirm>['onCancelConfirm']
  _blockedByCompletion: ReturnType<typeof useCompletion>['_blockedByCompletion']
  onUnhideItem: ReturnType<typeof useItemEdit>['onUnhideItem']
}

// 棚卸を始めた日（端末の地域の日付）。日をまたいだ棚卸の日付に使う（User決定 2026-11-05）
function _startDateOf(s: { startedAt?: unknown } | null | undefined): string | null {
  const at = s?.startedAt
  const t = at && (typeof at === 'string' || typeof at === 'number') ? new Date(at) : null
  return t && !Number.isNaN(t.getTime()) ? localDateKey(t) : null
}

/** 状態の部品（設定・在庫・セッション・同期）と入力の鍵・下書き・D1 への保存 */
function _flowA(d: SessionFlowDeps, fw: FlowForward) {
  const { activeTimer, currentView, queueConfigSave } = d
  const { config, dictionary, masterDict, setEmptyList } = useConfig()
  const { inventory, isCompleted, recountFlags } = useInventory()
  const {
    pendingSession, completionBusy, touch: touchSession, captureLifecycle, isLifecycleStale, clear: clearSession,
  } = useSession()
  const { state: syncState, isActive: syncActive, isHost: syncIsHost, auditLog } = useSync()

  // ── Modal state（confirmState・candidateState・pendingCandidates は sessionScreenState.js）──────────
  // モーダルが開いている間も inventory のライブ値を参照（リモート更新を即時反映）
  const confirmExisting = computed(() =>
    confirmState.value ? (inventory[confirmState.value.ingredient] ?? null) : null
  )

  // ── Transcript / テキスト検索（文字は sessionScreenState.js）────────────────────────
  const searchInputRef: Ref<unknown> = ref(null)

  // ── ゲスト担当完了の報告済み状態 ──────────────────────────────────────────────
  // 報告後は入力ロック状態になる。棚卸再開で解除される。
  const guestReported = ref(false)
  watch(syncActive, (v) => { if (!v) guestReported.value = false })

  // ゲストが棚卸完了を報告している間は入力を完全ロック
  const guestLocked = computed(() => syncActive.value && !syncIsHost.value && guestReported.value)
  // 完了中・結果不明中も入力を止める。組み立て済みの完了要求は固定されているので、
  // ここで編集できると「画面の内容」と「サーバーへ送る（送った）内容」がずれる
  // （再送は同じ body でしか通らない＝編集分は保存されない）。
  const inputLocked = computed(() => isCompleted.value || guestLocked.value || completionBusy.value)

  // ── 棚卸の下書き（composables/useDraft.js）──────────────────────────────────────
  const { _saveDraft, _restoreDraft, _restoreDraftAudit, _clearDraft } = useDraft({
    currentView, pendingSession, activeTimer, auditLog, touchSession,
  })

  // ── ホームで棚卸を消す・残った途中の数を捨てる（composables/useSessionDelete.js）──────────
  const { onDeleteSession, onNoOpenStock } = useSessionDelete({ _clearDraft, _blockedByCompletion: (...a: Parameters<FlowForward['_blockedByCompletion']>) => fw._blockedByCompletion(...a) })

  // ── 進行中の在庫の D1 への保存と復旧（composables/useInventoryPersist.js）──────────────
  const { _flushDebouncedSavesToQueue, _restoreAuditFromD1, _restoreInventoryFromD1 } = useInventoryPersist({
    currentView, pendingSession, syncActive, syncIsHost, queueConfigSave,
  })
  return {
    config, dictionary, masterDict, setEmptyList, inventory, isCompleted, recountFlags, pendingSession, completionBusy, touchSession,
    captureLifecycle, isLifecycleStale, clearSession, syncState, syncActive, syncIsHost, auditLog, confirmExisting, searchInputRef,
    guestReported, guestLocked, inputLocked, _saveDraft, _restoreDraft, _restoreDraftAudit, _clearDraft, onDeleteSession, onNoOpenStock,
    _flushDebouncedSavesToQueue, _restoreAuditFromD1, _restoreInventoryFromD1,
  }
}

/** 訊く・画面の見張り・時計・チャットとルームの知らせ・品目リストの同期 */
function _flowB(d: SessionFlowDeps, prev: ReturnType<typeof _flowA>, fw: FlowForward) {
  const { _configPayload, _localAudit, activeTimer, currentView, markActivity, practiceMode, showToast } = d
  const { config, pendingSession, captureLifecycle, isLifecycleStale, syncState, syncActive, syncIsHost, guestReported } = prev
  /**
   * アプリの中で訊く（標準の confirm() の置き換え）。標準と違って訊いている間も裏は動くので、
   * 答えが返るまでにアカウント・セッション・画面が変わっていたら「取りやめ」として扱う
   * （旧セッションへの答えで、いまのセッションを完了・退出させない）。
   */
  async function _ask(opts: Parameters<typeof askConfirm>[0]): Promise<boolean> {
    const origin = captureLifecycle()
    const view = currentView.value
    const ok = await askConfirm(opts)
    return ok && !isLifecycleStale(origin) && currentView.value === view
  }
  // 画面が切り替わったら、出ている確認は取りやめる
  watch(currentView, () => answerConfirm(false))

  function onUndone() {
    broadcastUndone()
    guestReported.value = false
    showToast('棚卸を再開しました', 2500, 'default')
  }

  // 棚卸・発注の画面にいる間に手で足した品目へ、そのセッションの印を付ける（破棄で一緒に消す・User決定 2026-10-27）
  watchEffect(() => setItemAddSession(currentView.value === 'session' && !practiceMode.value ? pendingSession.value?.id : null))

  // ── 棚卸の経過の時計（composables/useSessionClock.js）──────────────────────────────
  const { sessionPaused, sessionElapsed } = useSessionClock({ currentView, activeTimer })

  // ── チャットモーダル ───────────────────────────────────────────────────────────
  const showChat = ref(false)
  watch(showChat, (val) => { if (val) markMessagesRead() })

  // ゲストのモーダルが開いている最中に競合ロックが届いたら自動で閉じる
  watch(
    () => !syncIsHost.value && confirmState.value ? lockedIngredients.has(confirmState.value.ingredient) : false,
    (isLocked) => {
      if (isLocked && confirmState.value) {
        const ing = confirmState.value.ingredient
        fw.onCancelConfirm()
        showToast(`「${ing}」で競合が発生しました。まとめ役が解決します`, 3000, 'warning')
      }
    }
  )

  // ── チャットの通知（components/ChatNotifBanner.vue）──────────────────────────────
  const chatNotifBanner: Ref<{ show: (text: string, senderName: string) => void } | null> = ref(null)
  function showChatNotif(text: string, senderName = '') { chatNotifBanner.value?.show(text, senderName) }

  // ── ルームからの知らせと競合（composables/useRoomNotices.js）──────────────────────
  const { approveItemAdd, rejectItemAdd, onResolveConflict, approvedAddItem, onApprovedAddQty } = useRoomNotices({
    syncActive, syncIsHost, showToast, showChat, showChatNotif, markActivity, _localAudit, openConfirm: (...a: Parameters<FlowForward['openConfirm']>) => fw.openConfirm(...a),
  })

  // ── 複数人編集品目の開閉（一覧は components/SessionNotices.vue）────────────────────
  const conflictOpen = ref(false)

  // ── ホスト: 品目リスト変更をルーム全員に同期（debounce 300ms）─────────────────
  let _configBroadcastTimer: ReturnType<typeof setTimeout> | undefined
  watch(config, () => {
    if (!syncIsHost.value || !syncActive.value) return
    clearTimeout(_configBroadcastTimer)
    _configBroadcastTimer = setTimeout(() => {
      broadcastConfig(_configPayload())
    }, 300)
  }, { deep: true })

  // ── ルームコード変更を D1 に反映（ルーム作成・解散の追跡）──────────────────────
  watch(() => syncState.roomCode, (code) => {
    if (shopCode.value) updateActiveRoomInD1(code ?? null)
  })
  return {
    ...prev, _ask, onUndone, sessionPaused, sessionElapsed, showChat, chatNotifBanner, showChatNotif, approveItemAdd, rejectItemAdd,
    onResolveConflict, approvedAddItem, onApprovedAddQty, conflictOpen, _configBroadcastTimer,
  }
}

/** 品目を探す・登録・発注数・数量の確認・参加者の履歴・外からの入力 */
function _flowC(d: SessionFlowDeps, prev: ReturnType<typeof _flowB>, fw: FlowForward) {
  const {
    _configPayload, _localAudit, _orderId, _replenishFor, _setOrderNone, _todayStr, currentView, inventoryTableRef, markActivity,
    openUpgrade, showToast,
  } = d
  const { config, dictionary, masterDict, pendingSession, syncActive, syncIsHost, confirmExisting, searchInputRef, inputLocked } = prev
  // ── 品目を探す（声・文字。composables/useItemSearch.js）──────────────────────────
  const {
    _walkRegister, continuousMode, isListening, stopVoice, onVoiceButtonTap, onForceStop, _restartIfContinuous, onSearchFocus, onTextSearch,
  } = useItemSearch({
    config, dictionary, masterDict, candidateState, searchText, searchStatus, searchInputRef,
    syncActive, syncIsHost, pendingGuestRequest, openUpgrade, showToast,
    openConfirm: (...a: Parameters<typeof openConfirm>) => openConfirm(...a),   // useQuantityConfirm が下で作る（声を止めるためにこちらを先に作る）
    openItemForm: (v: typeof itemForm.value) => { itemForm.value = v },
  })

  // ── 棚卸・発注中の品目の登録と候補からの新規登録（composables/useSessionItemForm.js）──────────
  const {
    onSessionItemAdded, onSessionItemUnhide, onSessionItemUseExisting, onSessionItemRequest, onSessionItemFormClose, onCandidateCreate,
  } = useSessionItemForm({
    searchInputRef, showToast, _configPayload, _walkRegister, _restartIfContinuous,
    openConfirm: (...a: Parameters<typeof openConfirm>) => openConfirm(...a), onUnhideItem: (...a: Parameters<FlowForward['onUnhideItem']>) => fw.onUnhideItem(...a),
  })

  // ── タップ連続入力（品目タップで確定→自動で次の品目を開く。音声/文字検索は対象外）──
  // 連続入力は常にON（User決定 2026-10-17）。表を上から順に回る作業なので、確定したら次の品目を開く。
  // 1品目だけ直したいときは、次に開いた品目でキャンセルすれば止まる
  const tapContinuous = true
  try { localStorage.removeItem(STORAGE_KEYS.tapContinuous) } catch { /* 端末に保存できない・読めないときは諦める */ }

  // ── 発注数の同期と下書きの保存（composables/useOrderSync.js）──────────────────────
  const { _persistOrderDraft, _upsertOrderRecord } = useOrderSync({ pendingSession, _orderId, _todayStr, _setOrderNone })

  // ── 数量の確認・候補の選択（composables/useQuantityConfirm.js）────────────────────
  const {
    openConfirm, _applyOrderConfirm, onConfirm, onConfirmNavigate, onCancelConfirm, onConfirmRevert, confirmSlide, confirmCanPrev, confirmCanNext,
    onCandidateSelect, onCancelCandidate, onTableTap,
  } = useQuantityConfirm({
    syncActive, inventoryTableRef, searchInputRef, confirmExisting, inputLocked, tapContinuous,
    isListening, stopVoice, _restartIfContinuous, showToast, openUpgrade, markActivity,
    _localAudit, _replenishFor, _setOrderNone, _persistOrderDraft,
  })

  // ── 参加者の変更履歴（composables/useMemberHistory.js）──────────────────────────────
  const {
    memberHistoryTarget, openMemberHistory, _isMyEntry, openMyHistory, onMemberHistoryEdit, historyMembers,
  } = useMemberHistory({ inputLocked, openConfirm })

  // ── 外から数を入れる: バーコード・棚卸結果の CSV からの復元（composables/useExternalInput.js）──────────
  const { onBarcodeScanned, onRestoreInventory } = useExternalInput({ currentView, inputLocked, showToast, markActivity, openConfirm })
  return {
    ...prev, _walkRegister, continuousMode, isListening, stopVoice, onVoiceButtonTap, onForceStop, _restartIfContinuous, onSearchFocus,
    onTextSearch, onSessionItemAdded, onSessionItemUnhide, onSessionItemUseExisting, onSessionItemRequest, onSessionItemFormClose,
    onCandidateCreate, tapContinuous, _persistOrderDraft, _upsertOrderRecord, openConfirm, _applyOrderConfirm, onConfirm, onConfirmNavigate,
    onCancelConfirm, onConfirmRevert, confirmSlide, confirmCanPrev, confirmCanNext, onCandidateSelect, onCancelCandidate, onTableTap,
    memberHistoryTarget, openMemberHistory, _isMyEntry, openMyHistory, onMemberHistoryEdit, historyMembers, onBarcodeScanned,
    onRestoreInventory,
  }
}

/** 完了・画面を離れる・ルームの終わり・始める／再開する・表と品目の操作 */
function _flowD(d: SessionFlowDeps, prev: ReturnType<typeof _flowC>) {
  const {
    homeTab, dashboardOpen, settingsOpen, historyOpen, ordersOpen, _ORDER_NONE_PREFIX, _loadOrderData, _localAudit, _offerCarryStock,
    _orderId, _orderUndecided, _persistConfigToD1, _pushSnapshot, _restoreOrderDraft, _setNewSession, _startSessionView, actNoun,
    activeTimer, carriedStock, currentView, detailReturnView, detailSession, detailSnapshot, markActivity, onCreateRoomFromMain,
    practiceMode, showSync, showToast, soloRoom,
  } = d
  const {
    syncActive, syncIsHost, guestReported, inputLocked, _saveDraft, _restoreDraft, _clearDraft, _flushDebouncedSavesToQueue,
    _restoreAuditFromD1, _restoreInventoryFromD1, _ask, showChat, continuousMode, onForceStop, _upsertOrderRecord, _applyOrderConfirm,
  } = prev
  // ── 完了（composables/useCompletion.js）──────────────────────────────────────────
  const {
    completedAtDisplay, onComplete, orderExport, undecidedAsk, stockDone, onStockDoneDetail,
    _buildCompletionRequest, _showStockDone, _warnCompleteUnsaved, _blockedByCompletion, _resolveUnknownCompletion,
  } = useCompletion({
    currentView, practiceMode, guestReported, activeTimer, syncActive, syncIsHost, continuousMode, onForceStop,
    _exitPractice: () => _exitPractice(), _ask, actNoun, _orderUndecided, _orderId, _ORDER_NONE_PREFIX, _upsertOrderRecord, _startDateOf,
    _pushSnapshot, _markSelfDissolve: () => _markSelfDissolve(), _clearSelfDissolve: () => _clearSelfDissolve(), _setNewSession, _clearDraft,
    detailSnapshot, detailSession, detailReturnView, showToast,
  })

  // ── 画面を離れる（composables/useLeaveSession.js）──────────────────────────────────
  const { _goHomeMain, onGoHome, canDiscardFromMenu, onHomeBtn, onDiscardBtn, onStartNew, onSyncNewSession } = useLeaveSession({
    currentView, homeTab, dashboardOpen, settingsOpen, historyOpen, ordersOpen,
    practiceMode, continuousMode, onForceStop, _exitPractice: () => _exitPractice(), _ask, actNoun, showSync, showChat, soloRoom,
    _resolveUnknownCompletion, _buildCompletionRequest, _warnCompleteUnsaved, _showStockDone, _blockedByCompletion,
    _saveDraft, _markSelfDissolve: () => _markSelfDissolve(), _clearSelfDissolve: () => _clearSelfDissolve(), showToast,
  })

  // ── ルームとアカウントの終わりの受け口（composables/useRoomLifecycle.js）──────────────
  const { guestDone, _markSelfDissolve, _clearSelfDissolve } = useRoomLifecycle({
    currentView, showChat, showSync, guestReported, practiceMode, actNoun, continuousMode, onForceStop,
    _goHomeMain, _buildCompletionRequest, _flushDebouncedSavesToQueue, _saveDraft, showToast,
  })

  // ── 始める・再開する（composables/useSessionStart.js）──────────────────────────────
  const {
    onSessionStart, onStartPractice, _exitPractice,
    onViewSession, detailCanReopen, onReopenSession, reopenInfo, reopenMovesOpen,
    onSessionResume,
  } = useSessionStart({
    currentView, practiceMode, activeTimer, carriedStock, _offerCarryStock, onCreateRoomFromMain,
    _blockedByCompletion, _startSessionView, _loadOrderData, _restoreOrderDraft, _persistConfigToD1,
    _restoreAuditFromD1, _restoreDraft, _restoreInventoryFromD1,
    detailSnapshot, detailSession, detailReturnView, showToast,
  })

  // ── 棚卸の表の操作（composables/useTableActions.js）──────────────────────────────
  const { onEditSave, onTableUpdate, onSwipeZero, onBulk } = useTableActions({
    syncActive, inputLocked, showToast, markActivity, _localAudit, _applyOrderConfirm,
  })

  // ── 品目の編集（composables/useItemEdit.js）─────────────────────────────────────
  const {
    existingCategories, existingTagsA, existingTagsB, itemEdit, startEditItem, onItemEditSaved, onItemEditDeleted,
    onDeleteConfigItem, onHideItem, onHideItems, onUnhideItems, onUnhideItem,
  } = useItemEdit({ syncActive, showToast })
  return {
    ...prev, completedAtDisplay, onComplete, orderExport, undecidedAsk, stockDone, onStockDoneDetail, _buildCompletionRequest, _showStockDone,
    _warnCompleteUnsaved, _blockedByCompletion, _resolveUnknownCompletion, _goHomeMain, onGoHome, canDiscardFromMenu, onHomeBtn, onDiscardBtn,
    onStartNew, onSyncNewSession, guestDone, _markSelfDissolve, _clearSelfDissolve, onSessionStart, onStartPractice, _exitPractice,
    onViewSession, detailCanReopen, onReopenSession, reopenInfo, reopenMovesOpen, onSessionResume, onEditSave, onTableUpdate, onSwipeZero,
    onBulk, existingCategories, existingTagsA, existingTagsB, itemEdit, startEditItem, onItemEditSaved, onItemEditDeleted, onDeleteConfigItem,
    onHideItem, onHideItems, onUnhideItems, onUnhideItem,
  }
}

/** 品目マスタの一括削除・書き出し・日付・フィードバック・表の開いた区分 */
function _flowE(d: SessionFlowDeps, prev: ReturnType<typeof _flowD>) {
  const { _configPayload, _persistConfigToD1, onToggleRecountFlag, showToast } = d
  const { setEmptyList, recountFlags, pendingSession, clearSession, syncActive, _clearDraft } = prev
  // 品目マスタの一括削除（店舗コードゲートはページ側で確認済み）。軸は残す。
  function onClearMaster(opts: ClearMasterOpts = {}) {
    // 完了していない棚卸・発注はサーバーで消し済み（SessionListPage）。この端末の参照と下書きも外す
    const purged = Array.isArray(opts.purgedIds) ? opts.purgedIds : []
    for (const id of purged) _clearDraft(id)
    if (pendingSession.value?.id && purged.includes(pendingSession.value.id)) clearSession()
    setEmptyList({ resetAssignments: opts.resetAssignments === true })
    _persistConfigToD1()
    if (syncActive.value) broadcastConfig(_configPayload())
    showToast(opts.resetAssignments ? '品目と分け方を削除しました' : '品目を削除しました', 2600, 'default')
  }

  // ── CSV の書き出し（components/CsvExportConfirm.vue）─────────────────────────────
  // 未入力・在庫0の品目があれば確認を出してから保存する
  const csvExport: Ref<{ start: () => void } | null> = ref(null)
  function onExport() { csvExport.value?.start() }

  // ── Date ───────────────────────────────────────────────────────────────────────
  const dateStr = new Date().toLocaleDateString('ja-JP', {
    year: 'numeric', month: 'long', day: 'numeric', weekday: 'short',
  })

  // ── フィードバック（components/FeedbackPrompts.vue）──────────────────────────────
  const feedbackPrompts: Ref<{ openFeedback: () => void } | null> = ref(null)
  function openFeedback() { feedbackPrompts.value?.openFeedback() }

  // 表の開いた区分を覚える鍵（セッションごと）と、「あとで数える」のスワイプ（棚卸の画面の template から移した）
  const openStateKey = computed(() => pendingSession.value?.id ?? '')
  function onSwipeLater(item: string) { onToggleRecountFlag(item, !recountFlags[item]) }
  return {
    ...prev, onClearMaster, csvExport, onExport, dateStr, feedbackPrompts, openFeedback, openStateKey, onSwipeLater,
  }
}

export function useSessionFlow(d: SessionFlowDeps) {
  // 後の段で作る関数を、先の段から呼ぶ（呼ばれるのは組み立てが終わった後）
  const fw: FlowForward = {
    openConfirm: (...a) => st.openConfirm(...a),
    onCancelConfirm: () => st.onCancelConfirm(),
    _blockedByCompletion: (...a) => st._blockedByCompletion(...a),
    onUnhideItem: (...a) => st.onUnhideItem(...a),
  }
  const st = _flowE(d, _flowD(d, _flowC(d, _flowB(d, _flowA(d, fw), fw), fw)))
  const {
    _todayStr, actNoun, carriedStock, inventoryTableRef, onCreateRoomFromMain, onItemNote, onToggleRecountFlag, practiceMode, recountOpen,
    showSync, showToast, soloRoom,
  } = d
  const {
    confirmExisting, searchInputRef, guestReported, inputLocked, _restoreDraftAudit, onDeleteSession, onNoOpenStock, _restoreAuditFromD1,
    _restoreInventoryFromD1, _ask, onUndone, sessionPaused, sessionElapsed, showChat, chatNotifBanner, approveItemAdd, rejectItemAdd,
    onResolveConflict, approvedAddItem, onApprovedAddQty, conflictOpen, continuousMode, isListening, onVoiceButtonTap, onForceStop,
    onSearchFocus, onTextSearch, onSessionItemAdded, onSessionItemUnhide, onSessionItemUseExisting, onSessionItemRequest,
    onSessionItemFormClose, onCandidateCreate, onConfirm, onConfirmNavigate, onCancelConfirm, onConfirmRevert, confirmSlide, confirmCanPrev,
    confirmCanNext, onCandidateSelect, onCancelCandidate, onTableTap, memberHistoryTarget, openMemberHistory, _isMyEntry, openMyHistory,
    onMemberHistoryEdit, historyMembers, onBarcodeScanned, onRestoreInventory, completedAtDisplay, onComplete, orderExport, undecidedAsk,
    stockDone, onStockDoneDetail, _blockedByCompletion, onGoHome, canDiscardFromMenu, onHomeBtn, onDiscardBtn, onStartNew, onSyncNewSession,
    guestDone, onSessionStart, onStartPractice, onViewSession, detailCanReopen, onReopenSession, reopenInfo, reopenMovesOpen,
    onSessionResume, onEditSave, onTableUpdate, onSwipeZero, onBulk, existingCategories, existingTagsA, existingTagsB, itemEdit,
    startEditItem, onItemEditSaved, onItemEditDeleted, onDeleteConfigItem, onHideItem, onHideItems, onUnhideItems, onUnhideItem,
    onClearMaster, csvExport, onExport, dateStr, feedbackPrompts, openFeedback, openStateKey, onSwipeLater,
  } = st

  // ── 棚卸・発注の画面へ渡す（components/SessionScreen.vue・composables/sessionScreenContext.ts）──────────
  provideSessionScreen({
    _todayStr, actNoun, approveItemAdd, approvedAddItem, canDiscardFromMenu, carriedStock, completedAtDisplay,
    confirmCanNext, confirmCanPrev, confirmExisting, confirmSlide, conflictOpen, continuousMode, dateStr,
    existingCategories, existingTagsA, existingTagsB, guestReported, historyMembers, inputLocked, isListening, itemEdit,
    inventoryTableRef, searchInputRef,
    onApprovedAddQty, onBulk, onCancelCandidate, onCancelConfirm, onCandidateCreate, onCandidateSelect, onComplete, onConfirm,
    onConfirmNavigate, onConfirmRevert, onCreateRoomFromMain, onDeleteConfigItem, onDiscardBtn, onEditSave, onExport, onForceStop,
    onHomeBtn, onItemEditDeleted, onItemEditSaved, onItemNote, onResolveConflict, onSearchFocus,
    onSessionItemAdded, onSessionItemFormClose, onSessionItemRequest, onSessionItemUnhide, onSessionItemUseExisting,
    onStartNew, onSwipeLater, onSwipeZero, onTableTap, onTableUpdate, onTextSearch, onToggleRecountFlag, onUndone, onVoiceButtonTap,
    openMemberHistory, openMyHistory, openStateKey, practiceMode, recountOpen, rejectItemAdd, reopenInfo, reopenMovesOpen,
    sessionElapsed, sessionPaused, showChat, showSync, showToast, soloRoom, startEditItem,
  })

  return {
    _ask, _blockedByCompletion, _isMyEntry, _restoreAuditFromD1, _restoreDraftAudit, _restoreInventoryFromD1,
    chatNotifBanner, conflictOpen, csvExport, detailCanReopen, feedbackPrompts, guestDone, inputLocked,
    memberHistoryTarget, onBarcodeScanned, onCancelCandidate, onCancelConfirm, onClearMaster, onDeleteSession,
    onGoHome, onHideItem, onHideItems, onMemberHistoryEdit, onNoOpenStock, onReopenSession, onRestoreInventory,
    onSessionResume, onSessionStart, onStartPractice, onStockDoneDetail, onSyncNewSession, onUnhideItem,
    onUnhideItems, onViewSession, openFeedback, openMemberHistory, orderExport, showChat, stockDone, undecidedAsk,
  }
}
