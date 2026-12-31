/**
 * 起動（起動の画面と、開いたときの行き先・復元・店のデータの読み込み）。App.vue から移した（TS-001 段階A）。
 * 行き先の順: 削除の申請 > スタッフの招待 > 招待リンク > ゲストで入っていたルーム > 進行中の棚卸（ログイン済み）。
 * 店のデータを読み終えたら起動の画面を閉じ、送り切れなかった変更を送り直す。
 * App だけが持つもの（画面・進行中のセッション・下書きの復元・参加の入口）は受け取る。
 */
import { ref, watch, nextTick, onMounted, type Ref } from 'vue'
import { useConfig } from './useConfig.js'
import { useInventory } from './useInventory.js'
import { useSync, restoreSession, getSavedGuestSession, discardSavedSession, resumeGuest } from './useSync.js'
import { shopCode, loadStore, loadConfigFromD1, loadHistoryFromD1, resumePendingSaves } from './useStore.js'
import { isAuthenticated, refreshMe, isAdmin, pendingJoin } from './useAuth.js'
import { flushAuditQueue, restoreAuditQueue } from './useAuditSync.js'
import { deviceName, staffIdentity } from './useDeviceId.js'
import { initConnectivity } from './useConnectivity.js'
import { checkLedgerOnOpen } from './useLedgerCheck.js'
import { startPresence } from './usePresence.js'
import { startStoreFeed, onFeed } from './useStoreFeed.js'
import { syncPushOwner } from './usePush.js'
import { restoreLayers } from './nav.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { isDeleteAccountRoute } from '../utils/startupRoute.js'
import { isAiConnectRoute } from './aiConnect.js'
import { sessionMode } from './sessionScreenState.js'
import { isRecord } from './configShape.js'
import type { ItemConfig } from './configTypes.js'

/** App だけが持つもの（画面・進行中のセッション・下書きの復元・参加の入口） */
export interface BootDeps {
  currentView: Ref<string>
  pendingSession: Readonly<Ref<unknown>>
  restorePendingSession: () => unknown
  /** 再読み込みのときの画面の重なり（nav.js が history.state に残したもの）。開いた直後は null */
  _bootKeys: readonly unknown[] | null
  setStaffJoinToken: (v: string) => void
  showToast: (msg: string, duration?: number, type?: string) => void
  _askNameAndJoin: (code: string, joinSessionId?: unknown, type?: unknown) => void
  _enterStoreLink: (code: string, sessionId: string, type?: string) => Promise<void>
  _adoptConfigFromD1: (remote: unknown) => unknown
  _syncHistoryFromD1: (remote: unknown) => Promise<unknown>
  _pullMovements: () => Promise<unknown>
  _loadOrderData: () => Promise<unknown>
  _restoreDraftAudit: (sessionId: unknown) => void
  _restoreAuditFromD1: (sessionId: unknown) => Promise<void>
  _restoreInventoryFromD1: () => Promise<void>
  _restoreOrderDraft: () => void
}
/** 起動の中で使うもの（App から受けたものと、ここで作るもの） */
interface BootCtx extends BootDeps {
  config: ItemConfig
  isCompleted: Readonly<Ref<boolean>>
  syncState: { error?: unknown, mode?: unknown }
  bootReady: Ref<boolean>
  bootProgress: Ref<number>
}
// 進行中のセッション（useSession の値は確かめずに読む）
const _session = (v: unknown): Record<string, unknown> | null => (isRecord(v) ? v : null)

// 裏で動かし始めるもの（接続の見張り・記録の封・開いている知らせ・店の常時接続・通知の持ち主）
function _startBackground({ _syncHistoryFromD1, _pullMovements, _loadOrderData }: Pick<BootCtx, '_syncHistoryFromD1' | '_pullMovements' | '_loadOrderData'>): void {
  initConnectivity()
  // スタッフの役割・足し引きを取り直す（管理者が変えたら次に開いたときに反映・段 2-3）
  if (isAuthenticated.value) refreshMe()
  // 記録の封を裏で確かめる（REC-001）。合っていれば何も出さない。起動直後の画面が落ち着いてから
  setTimeout(() => { if (isAuthenticated.value) checkLedgerOnOpen(shopCode.value, { admin: isAdmin.value }) }, 5000)
  // アプリを開いている知らせ（管理者の「いま開いている」・段 2-5）
  startPresence()
  startStoreFeed()   // 店に1本の常時接続（SYNC-2）
  // 段3: 在庫の数（最後の棚卸＋入出庫）と発注の記録が別の端末で変わったら読み直す
  onFeed('stock', async () => {
    if (!shopCode.value) return
    const remote = await loadHistoryFromD1().catch(() => null)
    if (Array.isArray(remote)) await _syncHistoryFromD1(remote).catch(() => {})
    await _pullMovements()
  })
  onFeed('orders', () => _loadOrderData())
  // 通知を受けている端末が誰のものかを揃える（担当になった人への通知・TODO A）。ログインする人が変わったときも
  syncPushOwner()
  watch(() => staffIdentity.value?.id, () => syncPushOwner())
}

// 開いたときの行き先。起動をここで止めるときは true（削除の申請・スタッフの招待）
function _routeOnOpen(d: BootCtx): boolean {
  const { currentView, setStaffJoinToken, _askNameAndJoin, _enterStoreLink, bootReady } = d
  const params = new URLSearchParams(window.location.search)
  const roomCode   = params.get('room')
  const storeParam = params.get('store')
  const joinSid    = params.get('s')   // 招待リンクのセッションID（鍵）
  const joinType   = params.get('type') === 'order' ? 'order' : 'stock'

  // 公開Web削除申請（Play Console の Data deletion URL）。認証・ルーム・セッション復元より
  // 優先し、未ログインでもブラウザから削除申請できる専用ページを表示する。
  if (isDeleteAccountRoute(window.location.search)) {
    currentView.value = 'delete-account'
    return true
  }

  // AI とつなぐ「許可する」画面（?ai-connect・OAuth の同意）。ここで止め、画面が要求を読む
  if (isAiConnectRoute(window.location.search)) {
    currentView.value = 'ai-connect'
    bootReady.value = true
    return true
  }

  // スタッフの招待（?join=…・段 2-1）。招待の鍵はすぐ URL から消す（履歴・共有に残さない）。
  // 申請して承認を待っている端末も、ログインしていなければ待ちの画面へ戻す
  const joinToken = params.get('join')
  if (joinToken || (!isAuthenticated.value && pendingJoin())) {
    setStaffJoinToken(joinToken || '')
    if (joinToken) {
      const u = new URL(window.location.href); u.searchParams.delete('join')
      window.history.replaceState(window.history.state, '', u.pathname + (u.search ? u.search : '') + u.hash)
    }
    currentView.value = 'staff-join'
    bootReady.value = true
    return true
  }

  // ここで招待パラメータを消さない（→ _clearInviteParams のコメント）。
  // 消すのは参加が確定したとき（onConfirmName）と、結果ビューを閉じたとき。
  if (roomCode) {
    _askNameAndJoin(roomCode, joinSid, joinType)
  } else if (storeParam) {
    // 店舗コード = ルームコード（統一済み）なので D1 経由不要で直接参加
    // セッションID付きリンク: ライブ中なら参加、完了後なら読み取り専用の結果ビューへ
    if (joinSid) _enterStoreLink(storeParam, joinSid, joinType)
    else         _askNameAndJoin(storeParam, joinSid, joinType)
  } else {
    const guestSession = getSavedGuestSession()
    if (guestSession) {
      _rejoinGuest(guestSession, d)
    } else {
      _restoreHost(d)
    }
  }
  return false
}

// ゲスト参加中だったセッションへ戻る
function _rejoinGuest(guestSession: Record<string, unknown>, { currentView, showToast, _askNameAndJoin, syncState }: BootCtx): void {
  // ゲスト参加中だったセッションを優先復帰（ホスト登録があっても関係なく戻す）
  const rejoinType = guestSession.roomType === 'order' ? 'order' : 'stock'
  sessionMode.value = rejoinType
  currentView.value = 'session'
  const rejoinCode = String(guestSession.roomCode)
  const rejoinSid  = guestSession.sessionId ?? null
  if (deviceName.value) {
    resumeGuest(guestSession)
      .then(() => showToast('再参加しました', 3000, 'join'))
      .catch(() => {
        // 圏外など。外さず、つながったら戻る（数えた分は端末に残る）
        if (syncState.mode === 'joining') { showToast('オフラインです。つながったら参加し直します', 4000, 'warning'); return }
        discardSavedSession()
        showToast(syncState.error ? String(syncState.error) : '参加できませんでした', 5000, 'error')
        currentView.value = isAuthenticated.value ? 'sessions' : 'landing'
      })
  } else {
    discardSavedSession()
    _askNameAndJoin(rejoinCode, rejoinSid, rejoinType)
  }
}

// ゲストのセッションが無いとき: ホストのセッションを戻す
function _restoreHost({ currentView, pendingSession, restorePendingSession, _bootKeys, isCompleted, _restoreDraftAudit, _restoreAuditFromD1, _restoreInventoryFromD1, _loadOrderData, _restoreOrderDraft }: BootCtx): void {
  // ゲストセッションなし: ホストセッションを自動復元
  restoreSession()
  // 前回送り切れなかった変更履歴を再送する（再読込・アプリ再起動をまたぐ）
  restoreAuditQueue()
  flushAuditQueue()

  // 認証済み: 進行中のセッションがあれば直接復帰、なければ一覧へ
  if (isAuthenticated.value) {
    if (!isCompleted.value) restorePendingSession()
    // 行き先: 再読み込みなら直前の画面（棚卸か、ホームとその上の画面）。開いた直後なら進行中の棚卸 > ホーム。
    // ホームの上の画面（在庫・スタッフ・履歴…）は、ホームが出てから nav.js が開き直す
    const live = !!(_session(pendingSession.value)?.id && !isCompleted.value)
    const toSession = live && (_bootKeys ? _bootKeys[0] === 'view:session' : true)
    currentView.value = toSession ? 'session' : 'sessions'
    if (!toSession && _bootKeys?.[0] === 'view:history') nextTick(() => restoreLayers())
    // リロード時もセッションの種類でテーマ（青=棚卸 / 橙=発注）を復元する
    const ps = _session(pendingSession.value)
    sessionMode.value = ps?.type === 'order' ? 'order' : 'stock'
    // 進行中セッションがあれば D1 から在庫を復旧（端末紛失・キャッシュ消去対策）
    if (ps?.id && !isCompleted.value) {
      _restoreDraftAudit(ps.id)
      _restoreAuditFromD1(ps.id).catch(() => {})
      _restoreInventoryFromD1().catch(() => {})
      if (sessionMode.value === 'order') _loadOrderData().then(_restoreOrderDraft)
    }
  }
}

// 既存の店舗コードがある場合は D1 からデータを読み込む（起動画面の輪はこの進み具合で伸びる）
async function _loadStoreData({ bootProgress, pendingSession, config, _adoptConfigFromD1, _syncHistoryFromD1, _pullMovements, _loadOrderData }: BootCtx): Promise<void> {
  bootProgress.value = 0.2
  try {
    await loadStore(shopCode.value)
    bootProgress.value = 0.4
    const [remoteConfig, remoteHistory] = await Promise.all([
      loadConfigFromD1().finally(() => { bootProgress.value = Math.max(bootProgress.value, 0.6) }),
      loadHistoryFromD1().finally(() => { bootProgress.value = Math.max(bootProgress.value, 0.6) }),
    ])
    bootProgress.value = 0.8
    if (isRecord(remoteConfig) && Array.isArray(remoteConfig.order) && remoteConfig.order.length && (!_session(pendingSession.value)?.id || config.isCustom)) {
      _adoptConfigFromD1(remoteConfig)
    }
    await _syncHistoryFromD1(remoteHistory)
  } catch {
    // ネットワークエラーは無視してローカルデータで継続
  }
  // 入出庫・発注も読む（ログイン直後の _pullAccountConfig と同じ）。以前は起動では読まず、ログイン済みの端末は
  // 別の端末（スタッフなど）が入れた入出庫を、ログインし直すまで在庫の数に足さなかった（2026-11-28 E2E で発見）。
  // 待たない: 起動画面を長くしない。届いたら在庫の数が更新される
  _pullMovements()
  _loadOrderData()
}

// d: App だけが持つもの（currentView・pendingSession・restorePendingSession・_bootKeys・setStaffJoinToken・showToast・
// 参加の入口 _askNameAndJoin・_enterStoreLink・D1 から読んで反映する _adoptConfigFromD1・_syncHistoryFromD1・_pullMovements・
// _loadOrderData・下書きの復元 _restoreDraftAudit・_restoreAuditFromD1・_restoreInventoryFromD1・_restoreOrderDraft）
export function useBoot(d: BootDeps) {
  const { config } = useConfig()
  const { isCompleted } = useInventory()
  const { state: syncState } = useSync()

  // アプリを開いたときに1回だけ出す。同じタブの再読み込みでは出さない（User 2026-10-03・sessionStorage）。
  // 輪は読み込みの進み具合（bootProgress）に合わせて伸び、店舗のデータを読み終えたら閉じる（最低1.6秒・最長6秒）。
  // 削除申請ページとテスト（vitest）では出さない。
  function _splashAlreadyShown(): boolean {
    try { return sessionStorage.getItem(STORAGE_KEYS.splashShown) === '1' } catch { return false }
  }
  const showSplash = ref(import.meta.env.MODE !== 'test' && !isDeleteAccountRoute(window.location.search) && !isAiConnectRoute(window.location.search) && !_splashAlreadyShown())
  if (showSplash.value) { try { sessionStorage.setItem(STORAGE_KEYS.splashShown, '1') } catch { /* 出せなくても動く */ } }
  const bootReady = ref(false)
  const bootProgress = ref(0.08)

  onMounted(async () => {
    const ctx: BootCtx = { ...d, config, isCompleted, syncState, bootReady, bootProgress }
    _startBackground(ctx)
    if (_routeOnOpen(ctx)) return
    if (shopCode.value) await _loadStoreData(ctx)

    bootProgress.value = 1
    bootReady.value = true

    // 前回のアプリ終了時に残っていた未送信分を送り直す（DATA-002 Phase 2）。
    // バックフィルの後に置く: 履歴の差分送信で増えた分もまとめて片付く。
    resumePendingSaves()
  })

  return { showSplash, bootReady, bootProgress }
}
