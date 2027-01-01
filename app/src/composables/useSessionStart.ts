// 棚卸・発注を始める／練習／完了した棚卸を見る・直す／続きから再開・ルームへ戻る（App.vue から移した・TS-001 段階A）
import { ref, computed, type Ref } from 'vue'
import { useConfig } from './useConfig.js'
import { useInventory } from './useInventory.js'
import { useHistory } from './useHistory.js'
import { useMovements } from './useMovements.js'
import { useSession } from './useSession.js'
import {
  useSync, setExpectedSessionId, broadcastSessionStart, clearAuditLog, hasHostToken, dissolveRoomRemote, fetchRoomStatus,
} from './useSync.js'
import { shopCode } from './useStore.js'
import { isAuthenticated, getSessionLines, can, isAdmin, reopenSession, getSessions } from './useAuth.js'
import { reopenAsOfOf, movesSince, moveCounts, mdOf } from '../services/stockReopen.js'
import { buildSnapshotFromLines } from '../services/snapshotFromLines.js'
import { isSnapshotComplete } from '../utils/snapshotSync.js'
import { askConfirm } from './askConfirm.js'
import { sessionMode } from './sessionScreenState.js'
import { track } from '../utils/analytics.js'
import { isRecord } from './configShape.js'
import type { useActiveTimer } from './useActiveTimer.js'

/** 始める・再開するセッション（一覧の行・進行中のセッション。id のほかは確かめてから読む） */
export type StartSession = { id: string, [k: string]: unknown }
/** 始める・再開する・練習・完了した棚卸を見る・直すに App・useSessionFlow から受けるもの */
export interface SessionStartDeps {
  currentView: Ref<string>
  practiceMode: Ref<boolean>
  activeTimer: ReturnType<typeof useActiveTimer>
  carriedStock: Readonly<Ref<unknown>>
  _offerCarryStock: () => Promise<unknown>
  onCreateRoomFromMain: () => unknown
  /** 完了処理の最中なら true（useCompletion） */
  _blockedByCompletion: (opts?: { resumingSessionId?: string | null }) => boolean
  _startSessionView: (opts?: { loadConfig?: boolean }) => Promise<unknown>
  _loadOrderData: () => Promise<unknown>
  _restoreOrderDraft: () => void
  _persistConfigToD1: () => unknown
  _restoreAuditFromD1: (sessionId: unknown) => Promise<unknown>
  _restoreDraft: (sessionId: unknown) => void
  _restoreInventoryFromD1: () => Promise<unknown>
  /** 完了した棚卸の詳細（中身は読むときに確かめる） */
  detailSnapshot: Ref<unknown>
  detailSession: Ref<unknown>
  detailReturnView: Ref<string>
  showToast: (msg: string, duration?: number, type?: string) => void
}
// 通信の答え・エラー・詳細の中身は確かめてから読む
const _rec = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {})
const _str = (v: unknown): string => (typeof v === 'string' ? v : '')

// ルームに載せる（_autoRoom）・再開したセッションのルームへ戻る（_reconnectToRoom）
function _useRoomJoin({ practiceMode, _restoreDraft, showToast }: SessionStartDeps) {
  const { state: syncState, createRoom, leaveRoom } = useSync()
  // 店のセッションをルームに載せる。ルームが無い・別のセッションのときは、このセッションで始め直す
  // （手元の在庫と品目を DO へ送る）。届かない（オフライン等）ときは手元だけで続ける
  async function _autoRoom(session: StartSession | null | undefined): Promise<void> {
    if (!shopCode.value || !isAuthenticated.value || practiceMode.value || !session?.id) return
    const rtype = session.type === 'order' ? 'order' : 'stock'
    try {
      setExpectedSessionId(session.id)
      await createRoom(rtype)
      if (!(syncState.isSessionActive && syncState.sessionId === session.id)) broadcastSessionStart(session.id)
    } catch {
      setExpectedSessionId(null)
    }
  }

  // ルーム自動復帰（再開時）
  // 店舗ルームは shopCode 単位の共有シングルトンのため、DO のアクティブセッションが
  // このセッションと一致する時だけ復帰する。不一致なら乗っ取らず退出しオフライン継続。
  async function _reconnectToRoom(session: StartSession, status: unknown): Promise<void> {
    const rtype = session?.type === 'order' ? 'order' : 'stock'
    try {
      // status は先に GET /status で読んだもの（ルームを作らない）。ライブで同一セッションの時だけ復帰接続する。
      // ここで createRoom で確認すると、ライブでなくても hostToken を発行＝幽霊ルームが残る。
      const st = _rec(status)
      if (!(st.isActive && st.sessionId === session.id)) {
        // ライブルーム無し → 下書きを戻してから、このセッションでルームを始める（ひとりで始めた棚卸にも後から入れる）
        _restoreDraft(session.id)
        if (status) await _autoRoom(session)
        return
      }
      // 期待セッションIDを設定: joined ハンドラが同一セッション時のみ DO 在庫を適用
      setExpectedSessionId(session.id)
      await createRoom(rtype)
      if (syncState.isSessionActive && syncState.sessionId === session.id) {
        // 本物の再接続: このセッションのライブルームに復帰（ゲスト入力含む在庫を適用済み）
        showToast('復帰しました', 2500, 'join')
      } else {
        // 別セッションのルーム or 非アクティブ: 乗っ取らず即退出し、下書きでオフライン継続
        setExpectedSessionId(null)
        leaveRoom()
        _restoreDraft(session.id)
      }
    } catch {
      setExpectedSessionId(null)
      // 接続失敗（オフライン等）: 下書きから在庫を復元してオフライン継続
      _restoreDraft(session.id)
    }
  }
  return { _autoRoom, _reconnectToRoom }
}

// 練習（履歴に残さない・本来の品目リストを退避して戻す）
function _usePractice({ currentView, practiceMode, activeTimer, _blockedByCompletion, showToast }: SessionStartDeps) {
  const { loadSampleData, snapshotConfig, restoreConfigSnapshot } = useConfig()
  const { reset } = useInventory()
  const { captureLifecycle, isLifecycleStale, clear: clearSession } = useSession()
  const { isActive: syncActive, leaveRoom } = useSync()
  // セッション一覧から「練習モードで開始」（テスト用リスト・履歴に残さない・D1非永続）
  let _prepracticeConfig: ReturnType<typeof snapshotConfig> | null = null
  async function onStartPractice(): Promise<void> {
    if (_blockedByCompletion()) return
    sessionMode.value = 'stock'
    // 残存ルームの解散待ちの間にアカウントが切り替わりうる。そのまま進むと
    // 現在の在庫・セッションを消して練習モードへ入ってしまう（onSessionStart と同じ）。
    const origin = captureLifecycle()
    if (hasHostToken('stock')) await dissolveRoomRemote('stock')
    if (isLifecycleStale(origin)) {
      console.warn('[App] account/session changed while dissolving; not entering practice mode')
      return
    }
    if (syncActive.value) leaveRoom()
    practiceMode.value = true
    reset()
    clearAuditLog()
    clearSession()                            // D1 セッションを持たない（履歴に残さない）
    activeTimer.start()
    _prepracticeConfig = snapshotConfig()     // 本来の品目リストを退避（練習で上書きするため）
    loadSampleData()                          // 初期からあるテスト用リスト
    showToast('練習モードを開始しました（履歴には残りません）', 3500, 'default')
    currentView.value = 'session'
  }

  // 練習モードを抜けるときに本来の品目リストを復元する
  function _exitPractice(): void {
    practiceMode.value = false
    if (_prepracticeConfig) { restoreConfigSnapshot(_prepracticeConfig); _prepracticeConfig = null }
    reset()
    clearAuditLog()
  }
  return { onStartPractice, _exitPractice }
}

// 完了した棚卸を見る
function _useViewSession({ currentView, _blockedByCompletion, detailSnapshot, detailSession, detailReturnView, showToast }: SessionStartDeps) {
  const { getSnapshotBySessionId } = useHistory()
  const { pendingSession } = useSession()
  // セッション一覧から「完了済みセッション詳細」
  //
  // 端末にスナップショットが無ければ D1 の明細（inventory_lines）から組み立てて表示する
  // （DATA-002 Phase 1 / R-001）。端末を変えると詳細が開けなくなっていた実害への対処で、
  // 端末の localStorage にも D1 にも書き戻さない。読むだけ。
  const viewSessionLoading = ref(false)
  async function onViewSession(session: StartSession): Promise<void> {
    if (viewSessionLoading.value) return
    if (session?.id && session.id === pendingSession.value?.id && _blockedByCompletion()) return
    // sessionId で一致するものだけを端末の記録として採用する。
    // 以前は「日付が同じスナップショット」へfallbackしていたが、同じ日に2回棚卸すると
    // 別セッションの中身を出してしまう。取り違えて見せるより、サーバーから取り直す（fail-closed）。
    //
    // 中身の揃わないスナップショット（明細が空・書きかけ）は「端末に記録がある」と
    // 扱わない。サーバーには正しい明細があるのに空の詳細を見せてしまうため、
    // sessionId で明細を取り直す。
    let snap: unknown = getSnapshotBySessionId(session.id)
    if (snap && !isSnapshotComplete(snap)) snap = null

    if (!snap && session.id) {
      viewSessionLoading.value = true
      try {
        snap = buildSnapshotFromLines(await getSessionLines(session.id))
      } catch (err) {
        // 404 = この店舗に無いセッション。それ以外（通信・認証）は原因を分けて伝える
        const e = _rec(err)
        if (e.status && e.status !== 404) {
          console.error('[App] session lines fetch failed:', session.id, e.message ?? err)
          showToast('棚卸データを取得できませんでした。通信状況を確認してください', 3500, 'warning')
          viewSessionLoading.value = false
          return
        }
      } finally {
        viewSessionLoading.value = false
      }
    }

    if (!snap) {
      showToast('この棚卸の明細が見つかりません', 3000, 'warning')
      return
    }
    if (_rec(snap).truncated) {
      showToast('明細が多いため一部のみ表示しています', 3500, 'warning')
    }
    detailSnapshot.value = snap
    detailSession.value  = session ?? null
    detailReturnView.value = currentView.value === 'history' ? 'history' : 'sessions'
    currentView.value = 'session-detail'
  }
  return { viewSessionLoading, onViewSession }
}

// 完了した棚卸を続きから再開する
function _useReopen({ _restoreInventoryFromD1, detailSnapshot, detailSession, showToast }: SessionStartDeps, onSessionResume: (session: StartSession) => Promise<void>) {
  const { isCompleted } = useInventory()
  const { getMovements } = useMovements()
  const { pendingSession, ackCompletionFinalized } = useSession()
  const { isActive: syncActive } = useSync()
  // ── 完了した棚卸を続きから再開（User決定 2026-11-30・以前の「修正」をまとめた）──────────────
  // 同じ棚卸（同じ id）を進行中へ戻すので、ルームの招待リンクもそのまま使える。条件はサーバー（sessionReopen.js）が決める。
  // 再開して入れた数は「最初に完了した時点の在庫」として記録する（論理在庫＝この棚卸＋それより後の入出庫）
  const detailCanReopen = computed(() => {
    const s = isRecord(detailSession.value) ? detailSession.value : null
    return !!s && isAuthenticated.value && !!shopCode.value && s.type !== 'order' && !s.importBatchId && s.status === 'completed'
      && (isAdmin.value || can('stock.finish')) && !pendingSession.value?.id && !syncActive.value
  })
  async function onReopenSession(): Promise<void> {
    const s = _rec(detailSession.value), snap = _rec(detailSnapshot.value)
    const id = _str(s.id)
    if (!id) return
    const asOf = reopenAsOfOf(s, snap), day = mdOf(asOf)
    const c = moveCounts(movesSince(getMovements(), asOf))
    const moves = c.all ? [c.in ? `入庫 ${c.in}件` : '', c.out ? `出庫 ${c.out}件` : ''].filter(Boolean).join('・') : ''
    const ok = await askConfirm({
      title: `${day} の棚卸を直します`,
      body: [
        '完了を取り消して、続きから数え直します。招待リンクは前と同じです。',
        moves ? `この棚卸のあとに、${moves} の記録があります。直した数に、これらの入出庫を足し引きして今の在庫を出します。` : '',
        `${day} の時点の数を入れてください（今の数ではありません）。`,
      ].filter(Boolean).join('\n'),
      ok: '再開する',
    })
    if (!ok) return
    try {
      await reopenSession(id)
    } catch (e) {
      showToast(_str(_rec(e).message) || '再開できませんでした', 5000, 'warning')
      return
    }
    // 前の完了の要求が端末に残っていても、もう送らない（古い内容で完了し直さない）
    ackCompletionFinalized(id)
    let fresh: StartSession | null
    try {
      const rows: unknown = await getSessions()
      const row = Array.isArray(rows) ? rows.find((x: unknown) => _rec(x).id === id) : undefined
      fresh = isRecord(row) ? { ...row, id } : null
    } catch { fresh = null }
    await onSessionResume(fresh ?? { ...s, id, status: 'active', endedAt: null, reopenAsOf: asOf, reopenedAt: new Date().toISOString() })
    // 別の端末で完了した棚卸（この端末に記録が無い）でも、サーバーの控えから数を戻す
    await _restoreInventoryFromD1().catch(() => {})
    showToast(`${day} の棚卸を再開しました`, 3000, 'success')
  }
  // 再開中の帯: どの時点の数を入れるか・その後の入出庫（押すと一覧）
  const reopenInfo = computed(() => {
    const asOf = _str(pendingSession.value?.reopenAsOf)
    if (!asOf || sessionMode.value !== 'stock' || isCompleted.value) return null
    const moves = movesSince(getMovements(), asOf)
    return { day: mdOf(asOf), moves }
  })
  const reopenMovesOpen = ref(false)
  return { detailCanReopen, onReopenSession, reopenInfo, reopenMovesOpen }
}

export function useSessionStart(d: SessionStartDeps) {
  const {
    practiceMode, activeTimer, carriedStock, _offerCarryStock, onCreateRoomFromMain,
    _blockedByCompletion, _startSessionView, _loadOrderData, _restoreOrderDraft, _persistConfigToD1,
    _restoreAuditFromD1, _restoreDraft, showToast,
  } = d
  const { config } = useConfig()
  const { reset } = useInventory()
  const { pendingSession, begin: beginSession, resume: resumeSession, captureLifecycle, isLifecycleStale } = useSession()
  const { isActive: syncActive, leaveRoom } = useSync()
  const { _autoRoom, _reconnectToRoom } = _useRoomJoin(d)

  // セッション一覧から「セッション開始」（棚卸=stock / 発注=order の型付きセッション）
  async function onSessionStart(session: StartSession, mode: string = 'stock', { room = false }: { room?: boolean } = {}): Promise<void> {
    // 完了処理の最中に別セッションへ移ると、完了要求の対象と端末の状態がずれる
    if (_blockedByCompletion()) return
    const isOrder = mode === 'order'
    sessionMode.value = isOrder ? 'order' : 'stock'
    // 残存ルームの解散は通信を待つ。**待機中にアカウントが切り替わりうる**ので、
    // 切替前に選んだセッションをそのまま開始しない（別店舗の session を
    // beginSession してしまうと、reset() で現在の在庫まで消える）。
    const origin = captureLifecycle()
    // 棚卸: 残存ルームを解散。発注: 棚卸ルームは壊さず、この端末は現在のルームから離脱のみ。
    if (!isOrder && hasHostToken('stock')) await dissolveRoomRemote('stock')
    if (isLifecycleStale(origin)) {
      console.warn('[App] account/session changed while dissolving; not starting the selected session:', session?.id)
      return
    }
    if (isOrder && syncActive.value) leaveRoom()
    practiceMode.value = false
    beginSession(session)
    reset()
    clearAuditLog()
    activeTimer.start()
    // 空リストで開始しても自動でモーダルは開かない（検索→その場登録が主動線）。
    const startedEmpty = config.order.length === 0
    if (startedEmpty) _persistConfigToD1()
    track('session_started')
    await Promise.all([_startSessionView({ loadConfig: false }), isOrder ? _loadOrderData() : null])
    if (isOrder) {
      _restoreOrderDraft()
      if (!carriedStock.value) _offerCarryStock()
      showToast('発注確認を開始しました', 2600, 'default')
    }
    // 店のセッションは、ひとりで始めても必ずルームに載せる（スタッフが入っても同期・履歴・完了が揃う・User決定 2026-12-08）
    if (pendingSession.value?.id !== session?.id) return   // 待つ間に別のセッションへ移った
    await _autoRoom(session)
    // ホームの開始シートで「みんなで」を選んだ：ルームの QR を出す
    if (room) onCreateRoomFromMain()
  }

  // セッション一覧から「再開」
  async function onSessionResume(session: StartSession): Promise<void> {
    // 結果不明のまま離脱したセッションへは戻れる（戻って「完了」を押し直すのが復旧手段）
    if (_blockedByCompletion({ resumingSessionId: session?.id })) return
    sessionMode.value = session?.type === 'order' ? 'order' : 'stock'
    // 前セッションのメモリ残留を完全に断つ（共有ルーム由来の在庫汚染を防止）
    reset()
    clearAuditLog()
    practiceMode.value = false
    activeTimer.start()   // 下書きに保存済み稼働時間があれば _restoreDraft が resume() で継続する
    resumeSession(session)
    // 別端末で記録された変更履歴を取り込む（この端末の下書きには無い）
    _restoreAuditFromD1(session.id).catch(() => {})
    // 品目・発注・ルームの状態は一緒に読む（1つずつ待つと、入れた数が出るまでが遅い・User 2027-01-01）
    const isOrder = sessionMode.value === 'order'
    const status = shopCode.value && !syncActive.value ? fetchRoomStatus(shopCode.value, isOrder ? 'order' : 'stock', session.id).catch(() => null) : null
    await Promise.all([_startSessionView(), isOrder ? _loadOrderData() : null])
    if (isOrder) _restoreOrderDraft()
    if (shopCode.value && !syncActive.value) {
      // このセッションがライブなルームを持つ時だけ復帰判定する
      await _reconnectToRoom(session, await status)
    } else {
      // 店舗コードなし: 下書きから在庫を復元
      _restoreDraft(session.id)
    }
  }

  const { onStartPractice, _exitPractice } = _usePractice(d)
  const { viewSessionLoading, onViewSession } = _useViewSession(d)
  const { detailCanReopen, onReopenSession, reopenInfo, reopenMovesOpen } = _useReopen(d, onSessionResume)

  return {
    onSessionStart, _autoRoom, onStartPractice, _exitPractice,
    viewSessionLoading, onViewSession, detailCanReopen, onReopenSession, reopenInfo, reopenMovesOpen,
    onSessionResume,
  }
}
