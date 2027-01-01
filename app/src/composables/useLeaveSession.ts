/**
 * 棚卸・発注の画面を離れる（ホームへ戻る・結果不明のまま戻る・破棄・新しい棚卸・ルームでの新しいセッション）。
 * App.vue から移した（TS-001 段階A）。離れる前にサーバーへ状態を書き（完了は completed・途中は active）、
 * 書けなければ画面を離れない。完了の処理中・結果不明のあいだは止める。
 */
import { computed, watch, type Ref } from 'vue'
import { useSession } from './useSession.js'
import { useInventory } from './useInventory.js'
import { useHistory } from './useHistory.js'
import { useSync, broadcastSessionStart, clearAuditLog, captureSyncConnection, isSyncConnectionStale } from './useSync.js'
import { isAuthenticated } from './useAuth.js'
import { forgetScreens } from './nav.js'
import { staffPageOpen } from './staffNav.js'
import { aiMenuOpen } from './aiMenu.js'
import { canDiscardSession } from './sessionRights.js'
import { pendingDiscardId, pendingDiscardConfirmed, showOrderSchedule } from './appMenuState.js'
import { completionErrorMessage, COMPLETION_STOCK } from '../services/sessionCompletion.js'
import type { CompletionRequestLike } from './useRoomLifecycle.js'
import { sessionMode, orderDraft } from './sessionScreenState.js'
import { isRecord } from './configShape.js'
import type { askConfirm } from './askConfirm.js'

/** 棚卸の画面を離れるのに App・useSessionFlow から受けるもの */
export interface LeaveSessionDeps {
  currentView: Ref<string>
  homeTab: Ref<string>
  dashboardOpen: Ref<boolean>
  settingsOpen: Ref<boolean>
  historyOpen: Ref<boolean>
  ordersOpen: Ref<boolean>
  practiceMode: Readonly<Ref<boolean>>
  continuousMode: Readonly<Ref<boolean>>
  onForceStop: () => void
  _exitPractice: () => void
  _ask: (opts: Parameters<typeof askConfirm>[0]) => Promise<boolean>
  actNoun: Readonly<Ref<string>>
  showSync: Ref<boolean>
  showChat: Ref<boolean>
  soloRoom: Readonly<Ref<boolean>>
  _resolveUnknownCompletion: () => Promise<boolean>
  /** 完了要求（useCompletion が作る。TS になったら CompletionRequest にする） */
  _buildCompletionRequest: () => CompletionRequestLike
  _warnCompleteUnsaved: (result: unknown) => void
  _showStockDone: (sessionId: unknown, fallback?: unknown) => void
  _blockedByCompletion: () => boolean
  _saveDraft: (sessionId: unknown) => void
  _markSelfDissolve: () => void
  _clearSelfDissolve: () => void
  showToast: (msg: string, duration?: number, type?: string) => void
}
// サーバーの答え（完了・進行中の書き込み）は確かめてから読む
const _res = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {})

// 棚卸を離れてホームへ返す（_goHomeMain）
function _useGoHomeMain({ currentView, homeTab, dashboardOpen, settingsOpen, historyOpen, ordersOpen }: LeaveSessionDeps): () => void {
  /** ホームの上に開いている画面を全部閉じる（開いている印はモジュール側にあり、画面を跨いで残る） */
  function _closeHomePages(): void {
    homeTab.value = 'home'
    for (const open of [dashboardOpen, settingsOpen, historyOpen, ordersOpen]) open.value = false
  }
  // ログアウト（別の端末のログインで切れたときも）: 開いていた画面を忘れ、次のログインはホームから（User 2027-01-01）。
  // 画面が外れてから忘れる（開いている層が履歴を書き直さないように）
  watch(isAuthenticated, on => {
    if (on) return
    _closeHomePages()
    for (const open of [staffPageOpen, aiMenuOpen, showOrderSchedule]) open.value = false
    forgetScreens()
  }, { flush: 'post' })
  /**
   * 棚卸セッションを離れてホームへ返す。**ホームタブ**で開く（開始もホームのショートカットから・User決定 2026-10-10）。
   *
   * ホームのタブ（_persistedTab）と在庫分析 overlay はモジュール側に持っていて画面を跨いで残る。
   * ダッシュボードタブを見てから棚卸へ入ると、戻ったときもそこへ出てしまい、
   * 「品目を準備する → 棚卸をする → 仕入れ」の主導線が見えない。棚卸から戻る先は常に主導線にする。
   */
  function _goHomeMain(): void {
    // **ルームに参加しただけのゲストは、この店舗のセッション一覧を持たない。**
    // 一覧はホスト側の面（過去の棚卸・履歴・削除・データ管理への入口）で、
    // 招待リンクで入っただけの端末を通してよい場所ではない。
    // 認証していない端末はランディングへ返す（ゲストの出口はここ）。
    _closeHomePages()
    currentView.value = isAuthenticated.value ? 'sessions' : 'landing'
  }
  return _goHomeMain
}

// 完了済みの棚卸を離れる前に、完了をサーバーへ書く。書けなければ false（画面を離れない）
function _useLeaveCompleted({ _buildCompletionRequest, _warnCompleteUnsaved, _showStockDone, showToast }: LeaveSessionDeps): () => Promise<boolean> {
  const { pendingSession, complete: completeSessionD1, ackCompletionFinalized } = useSession()
  const { commitSnapshot } = useHistory()
  return async function leaveCompleted(): Promise<boolean> {
    const completedId = pendingSession.value?.id
    // 完了済みセッションを離れる経路でも、サーバーへ書けなければ画面を離れない。
    // ここで抜けると draft と session 参照が消え、完了を記録し直す手段が無くなる。
    // 完了ボタンの要求が走っている最中なら、useSession がそれへ合流させる（要求は1本）。
    //
    // 送るのは完了ボタンと同じ helper の payload（第2セッション §2）。
    // 以前はここだけ snapshot 無しで呼んでおり、現行 Worker では 400 になる。
    const req = _buildCompletionRequest()
    if (!req.ok) {
      console.error('[App] completion payload unavailable (go home):', req.reason)
      showToast(completionErrorMessage(String(req.reason ?? '')), 6000, 'error')
      return false
    }
    const completed = _res(await completeSessionD1(req))
    if (completed.stale) return false
    if (!completed.ok) {
      // reopenSession() は呼ばない。完了済みを端末側で「進行中」へ戻すと、
      // 次のホームで active がサーバーへ飛び、確定済みの completed を巻き戻す。
      _warnCompleteUnsaved(completed)
      // 別内容で確定済み（409）なら、この画面から確定し直す手段は無い。
      // サーバーの記録を正として離脱させる（次の履歴取得で正しい内容が入る）。
      if (!completed.conflict) return false
      // 409 のときは useSession が保持していた要求を捨てている（再送しても解消しない）
    } else {
      if (req.type === COMPLETION_STOCK) {
        if (isRecord(req.snapshot)) commitSnapshot(req.snapshot, isRecord(completed.result) ? completed.result : undefined)
        // 送り直しで確定した棚卸にも、まとめを出す（ホームへ戻ったところで見える）
        _showStockDone(completedId, req.snapshot)
      }
      ackCompletionFinalized(completedId ?? '')
    }
    return true
  }
}

// 破棄と、完了後の新しい棚卸
function _useDiscardAndNew({ currentView, practiceMode, continuousMode, onForceStop, _ask, actNoun, soloRoom,
  _blockedByCompletion, _markSelfDissolve, _clearSelfDissolve }: LeaveSessionDeps, onGoHome: () => Promise<void>) {
  const { pendingSession, completionBusy, captureLifecycle, isLifecycleStale } = useSession()
  const { filledCount, isCompleted, reset } = useInventory()
  const { isActive: syncActive, isHost: syncIsHost, dissolveRoom } = useSync()
  // 破棄（User 2026-12-08）: 🏠 は迷わず中断してホームへ。破棄はヘッダーの専用ボタンから、確認を出してから。
  // 破棄できるのは始めた人と管理者以上（composables/sessionRights.js・サーバーも同じ規則）。
  // 確認のあとホームへ戻り、ホームの破棄（消す直前にサーバーの状態を確かめる）で消す。破棄の実装を1つに保つため
  const canDiscardFromMenu = computed(() =>
    isAuthenticated.value && !practiceMode.value && !isCompleted.value && !!pendingSession.value?.id
    && !completionBusy.value && canDiscardSession(pendingSession.value) && !pendingSession.value?.reopenedAt)
  function onHomeBtn(): void { onGoHome() }
  async function onDiscardBtn(): Promise<void> {
    if (_blockedByCompletion() || !canDiscardFromMenu.value) return
    const n = sessionMode.value === 'order' ? Object.keys(orderDraft.value).length : filledCount.value
    const ok = await _ask({
      title: `この${actNoun.value}を破棄しますか？`,
      body: `入力済みの ${n}品目と変更履歴を破棄します。履歴には残りません。\n24時間以内なら、ホームの「${actNoun.value}」から元に戻して始められます。\nあとで続けるだけなら、左上の家の印で中断してください。`,
      ok: '破棄する', danger: true,
    })
    if (!ok) return
    const id = pendingSession.value?.id
    if (!id) return
    pendingDiscardId.value = id
    pendingDiscardConfirmed.value = true
    await onGoHome()
    // ホームへ戻れなかった（確認で取りやめ等）なら、破棄の予約も取り消す
    if (currentView.value === 'session') { pendingDiscardId.value = null; pendingDiscardConfirmed.value = false }
  }

  // 完了後に新規棚卸を開始
  async function onStartNew(): Promise<void> {
    if (_blockedByCompletion()) return
    // ホスト中はルームを解散してから開始（ゲストと在庫が乖離するのを防ぐ）
    if (syncIsHost.value && syncActive.value) {
      if (!soloRoom.value && !await _ask({ title: '新しい棚卸を始めますか？', body: 'いまの招待は終わります。', ok: '終えて始める', danger: true })) return
      _markSelfDissolve()
      const origin     = captureLifecycle()
      const connection = captureSyncConnection()
      const dissolved  = await dissolveRoom()
      // 解散が中止された／待機中に切り替わったなら、reset() で現在の在庫を消さない
      if (dissolved?.ok === false || isLifecycleStale(origin) || isSyncConnectionStale(connection)) {
        _clearSelfDissolve()
        console.warn('[App] session or connection changed while dissolving; not starting a new session')
        return
      }
    }
    reset()
    clearAuditLog()
    if (continuousMode.value) onForceStop()
  }
  return { canDiscardFromMenu, onHomeBtn, onDiscardBtn, onStartNew }
}

export function useLeaveSession(d: LeaveSessionDeps) {
  const {
    currentView, practiceMode, continuousMode, onForceStop, _exitPractice, _ask, actNoun, showSync, showChat,
    _resolveUnknownCompletion, _saveDraft, showToast,
  } = d
  const {
    pendingSession, isCompleting: completing, completionUnknown, markActive: markSessionActive, clear: clearSession,
  } = useSession()
  const { filledCount, isCompleted } = useInventory()
  const { isActive: syncActive, leaveRoom } = useSync()
  const _goHomeMain = _useGoHomeMain(d)
  const leaveCompleted = _useLeaveCompleted(d)

  // メイン画面のホームアイコン／端末の戻る → ホーム（発注セッションだけ「仕入れ」の発注タブ）
  async function onGoHome(): Promise<void> {
    // 練習モード: 保存せず破棄して戻る
    if (practiceMode.value) {
      if (filledCount.value > 0 && !await _ask({ title: '練習を終了して一覧に戻りますか？', body: '結果は保存されません。', ok: '終了する' })) return
      if (continuousMode.value) onForceStop()
      _exitPractice()
      clearSession()
      if (isAuthenticated.value) _goHomeMain()
      else currentView.value = 'landing'
      sessionMode.value = 'stock'
      return
    }

    // 完了要求が走っている間は画面を離れない。以前はここで isCompleted がまだ false のため
    // markSessionActive() が走り、直後に確定するサーバー側の completed を active へ
    // 巻き戻していた（明細と履歴はあるのに進行中に見えるセッションができる）。
    if (completing.value) {
      showToast(`${actNoun.value}の完了処理中です。結果が出るまでお待ちください`, 3000, 'warning')
      return
    }
    // 結果不明: active は書かず、まずサーバーの状態を確認してから同じ完了要求を送り直す。
    if (completionUnknown.value) {
      if (await _resolveUnknownCompletion()) return
      // ここへ来る = サーバーの状態を読めなかった。サーバーが戻るまで画面に閉じ込めない。
      // 入力も再送用の body も端末に残っており、一覧から再開して押し直せば確定できる。
      if (!await _ask({
        title: `${actNoun.value}の完了結果をまだ確認できません。一覧に戻りますか？`,
        body: '入力内容と送信済みの内容はこの端末に残ります。\nあとで再開して「完了」を押すと確定できます。',
        ok: '一覧に戻る',
      })) return
      _leaveUnresolvedSession()
      return
    }

    // 🏠 はそのまま中断する（確認を出さない・User決定 2026-12-08）。ルームは残り、ほかの人は続けられる
    // ホストでも解散せず退出するだけ（ルームは残りゲストは継続できる）
    if (syncActive.value) leaveRoom()

    // 状態を書き込んでから遷移（完了は completed、未完了は進行中=active のまま品目数を確定保存）
    if (isCompleted.value) {
      if (!await leaveCompleted()) return
    } else {
      _saveDraft(pendingSession.value?.id)
      const marked = _res(await markSessionActive(filledCount.value))
      // 応答を待つ間にアカウント・セッションが切り替わった。いまの画面を閉じない
      // （旧店舗の結果で現在のセッションを clear すると入力が行き場を失う）。
      if (marked.stale) return
    }

    if (continuousMode.value) onForceStop()
    clearSession()
    showSync.value = false
    showChat.value = false
    _goHomeMain()
    sessionMode.value = 'stock'   // 画面遷移後にテーマを戻す（発注→ホームで一瞬青くなるのを防ぐ）
  }

  /**
   * 結果不明のまま一覧へ戻る。
   *
   * **`markSessionActive()` を呼ばない。** サーバーが完了を記録済みだった場合に
   * active で巻き戻すと、明細と履歴はあるのに進行中に見えるセッションができる。
   * **`clearSession()` も呼ばない。** clear は intent（再送用の body）ごと捨てるため、
   * 同じ内容で確定し直す手段が無くなり、作り直した body は 409 で弾かれる。
   *
   * `completionUnknown` は下ろさない。別セッションの開始・削除は引き続き止まり、
   * このセッションへの再開だけが通る（`_blockedByCompletion`）。
   */
  function _leaveUnresolvedSession(): void {
    _saveDraft(pendingSession.value?.id)
    if (continuousMode.value) onForceStop()
    if (syncActive.value) leaveRoom()
    showSync.value = false
    showChat.value = false
    _goHomeMain()
    sessionMode.value = 'stock'
  }

  // SyncModal からの新規セッション開始（在庫をDOへ送信）
  // ホストがルーム作成前に入力した在庫はそのまま引き継ぐ（joined ハンドラでスキップ済み）
  function onSyncNewSession({ sessionId }: { sessionId: string }): void {
    broadcastSessionStart(sessionId)
  }

  const { canDiscardFromMenu, onHomeBtn, onDiscardBtn, onStartNew } = _useDiscardAndNew(d, onGoHome)
  return { _goHomeMain, onGoHome, canDiscardFromMenu, onHomeBtn, onDiscardBtn, onStartNew, onSyncNewSession }
}
