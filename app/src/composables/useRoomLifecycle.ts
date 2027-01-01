/**
 * ルームとアカウントの終わりの受け口（解散・ゲストの退出・セッションの終わり・新しい棚卸・アカウントの切り替え・失効）。
 * App.vue から移した（TS-001 段階A）。どれも画面と棚卸を片付けるので、通知が古いルーム・古いセッションのものでないかを
 * 世代（セッション・同期の接続）で確かめてから片付ける。失効では片付ける前に下書きと未送信を残す。
 */
import { ref, onUnmounted, type Ref } from 'vue'
import { useSession } from './useSession.js'
import { useInventory } from './useInventory.js'
import { useConfig } from './useConfig.js'
import {
  useSync, setDissolvedCallback, setGuestLeaveCallback, setSessionEndedCallback, setNewSessionStartedCallback,
  clearAuditLog, captureSyncConnection, isSyncConnectionStale,
} from './useSync.js'
import { isAuthenticated, clearAuthLocal, setAccountResetHandler } from './useAuth.js'
import { clearLocalAccountData } from './accountData.js'
import { setAuthInvalidatedHandler } from '../utils/api.js'
import { clearAuditQueue } from './useAuditSync.js'
import { shopCode, noteAuthInvalidated } from './useStore.js'
import { deviceName } from './useDeviceId.js'
import { sessionMode } from './sessionScreenState.js'
import { isRecord } from './configShape.js'

/** 完了要求（useCompletion の _buildCompletionRequest が作る。ok のほかは useSession が読む） */
export type CompletionRequestLike = { ok: boolean, [k: string]: unknown }
/** ルームとアカウントの終わりの受け口に App・useSessionFlow から受けるもの */
export interface RoomLifecycleDeps {
  currentView: Ref<string>
  showChat: Ref<boolean>
  showSync: Ref<boolean>
  guestReported: Ref<boolean>
  practiceMode: Readonly<Ref<boolean>>
  actNoun: Readonly<Ref<string>>
  continuousMode: Readonly<Ref<boolean>>
  onForceStop: () => void
  _goHomeMain: () => void
  _buildCompletionRequest: () => CompletionRequestLike
  _flushDebouncedSavesToQueue: (code: string) => void
  _saveDraft: (sessionId: unknown) => void
  showToast: (msg: string, duration?: number, type?: string) => void
}
/** ゲスト: ホストが完了してルームが閉じた */
export interface GuestDone { noun: string, name: string, count: number | null }
type Flags = { hostCompletedLeave: boolean }
// 進行中のセッションと完了の答えは確かめてから読む（useSession の値）
const _rec = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {})

/** セッションの終わりの知らせを扱うのに使う値 */
function _endCtx({ showToast, practiceMode, actNoun, _buildCompletionRequest }: RoomLifecycleDeps, flags: Flags, guestDone: Ref<GuestDone | null>, _closeCompletedByOther: () => void) {
  const {
    pendingSession, isCompleting: completing, completionBusy, complete: completeSessionD1, captureLifecycle, isLifecycleStale,
  } = useSession()
  const { inventory, isCompleted } = useInventory()
  const { isHost: syncIsHost, leaveRoom } = useSync()
  return {
    showToast, practiceMode, actNoun, _buildCompletionRequest, flags, guestDone, _closeCompletedByOther,
    pendingSession, completing, completionBusy, completeSessionD1, captureLifecycle, isLifecycleStale, inventory, isCompleted, syncIsHost, leaveRoom,
  }
}
type EndCtx = ReturnType<typeof _endCtx>

/**
 * 店の仲間（同じ店でログインして同じルームにいる人）が完了した。自分は完了を送らずに閉じてホームへ
 * （ひとりで始めた棚卸にスタッフが入っても、ルームと同じに閉じる・User決定 2026-12-08）。
 * 自分が完了したとき（完了の要求中・完了済み）は合流へ
 */
function _completedByTeammate(c: EndCtx, status: unknown, sessionId: unknown, wasHost: boolean): boolean {
  return status === 'completed' && !!sessionId && sessionId === c.pendingSession.value?.id && wasHost
    && isAuthenticated.value && !c.practiceMode.value && !c.isCompleted.value && !c.completing.value && !c.completionBusy.value
}

/** 完了の知らせを自分のセッションへ合流させる。続けて退出・通知してよければ true */
async function _settleCompleted(c: EndCtx, status: unknown, sessionId: unknown, origin: ReturnType<EndCtx['captureLifecycle']>): Promise<boolean> {
  if (status === 'completed' && sessionId && sessionId === c.pendingSession.value?.id) {
    const req = c._buildCompletionRequest()
    if (req.ok) {
      const completed = _rec(await c.completeSessionD1(req))
      if (completed.stale || c.isLifecycleStale(origin)) {
        console.warn('[App] session_ended: account/session changed while completing; ignoring:', sessionId)
        return false
      }
    } else {
      console.error('[App] session_ended: completion payload unavailable:', req.reason)
    }
  } else if (status === 'completed' && (!sessionId || c.pendingSession.value?.id)) {
    // 対象を特定できない通知（sessionId 欠落）と、**自分の進行中セッションとは別の**
    // セッションの通知は fail-closed。完了させないだけでなく、退出も通知もしない。
    // 古いルームから遅れて届いた通知で、いま参加しているルームを閉じてしまうため。
    console.warn('[App] session_ended: not for the current session; ignoring:', sessionId)
    return false
  }
  // 自分のセッションを持たないゲストは、ホストの完了通知で従来どおり退出する
  // （このルームについての通知であり、取り違える対象が無い）。
  return true
}

/** 退出も通知も、通知を受けた時点のホスト/ゲストで判断する（await 中の変化に従わない） */
function _leaveOrTell(c: EndCtx, status: unknown, wasHost: boolean): void {
  if (!wasHost && status === 'completed') {
    // ゲスト: ホストが完了 → 即座にホームへ遷移
    // 通知だけでランディングへ戻すと、店に登録していない人には行き止まりになる。
    // 終わったことを1画面で伝える（退出で在庫・名前が消える前に控える）。
    c.guestDone.value = {
      noun: c.actNoun.value,
      name: deviceName.value || '',
      count: sessionMode.value === 'order' ? null : Object.values(c.inventory).filter(e => e.localEntry).length,
    }
    c.flags.hostCompletedLeave = true
    c.leaveRoom()
  } else {
    const msg = status === 'completed' ? '棚卸セッションが完了しました' : 'セッションが中断されました'
    c.showToast(msg, 4000, status === 'completed' ? 'join' : 'warning')
  }
}

// セッションの終わり（完了・中断）と、まとめ役の新しい棚卸。flags.hostCompletedLeave は退出のトーストを出し分ける印
function _registerSessionEnded(d: RoomLifecycleDeps, flags: Flags, guestDone: Ref<GuestDone | null>, _closeCompletedByOther: () => void): void {
  const c = _endCtx(d, flags, guestDone, _closeCompletedByOther)
  setSessionEndedCallback(async (status, sessionId) => {
    // ホスト自身の完了処理が走っている最中に自分の session_ended を受けても、
    // useSession が実行中の1本へ合流させるので完了要求は増えない。
    //
    // 完了要求は本番経路すべてで同じ helper から作る（第2セッション §2）。
    // 以前はここだけ snapshot 無しで呼んでおり、snapshot 必須化した現行 Worker では
    // 400 snapshot_required になる＝ホストの完了がこの経路から壊れていた。
    //
    // **どのセッションの通知かを必ず確かめる。** 古いルームから遅れて届いた session_ended で
    // いま開いている別のセッションを完了させない。sessionId を持たない通知（sessionId を
    // 保存していないルーム）は、対象を特定できないので完了させない（fail-closed）。
    // ホスト自身の完了は `_finishSession` が主経路で、ここはそれへ合流するだけの保険。
    //
    // **await をまたぐので、通知を受けた時点の状態を捕まえておく。** 完了APIを待っている
    // 間にアカウント・セッション・ルームが切り替わると、この続きが「いま参加している
    // ルーム」を leaveRoom() し、現在の作業を閉じてしまう。
    const origin = c.captureLifecycle()
    const wasHost = c.syncIsHost.value
    if (_completedByTeammate(c, status, sessionId, wasHost)) {
      c._closeCompletedByOther()
      return
    }
    if (!await _settleCompleted(c, status, sessionId, origin)) return
    _leaveOrTell(c, status, wasHost)
  })
  setNewSessionStartedCallback(() => {
    c.showToast('まとめ役が新しい棚卸を開始したため退室します', 4000, 'warning')
    flags.hostCompletedLeave = true
    c.leaveRoom()
  })
}

// アカウントの切り替え・失効
function _registerAccountEnd({ currentView, _flushDebouncedSavesToQueue, _saveDraft, showToast }: RoomLifecycleDeps, flags: Flags): void {
  const { pendingSession, clear: clearSession } = useSession()
  const { reset } = useInventory()
  const { isActive: syncActive, leaveRoom } = useSync()
  // 別アカウントでログイン/登録したとき、前アカウントのローカルデータを全消去する
  // （品目マスタ・棚卸・発注・入出庫・履歴等がアカウント境界を越えて見える漏洩を防ぐ）
  setAccountResetHandler(() => {
    clearLocalAccountData()
    clearSession()
    reset()
    clearAuditLog()
    // 旧アカウントで作った記録を新しいトークンで送らない
    clearAuditQueue()
  })

  /**
   * 別端末で同じ店舗にログインされ、この端末のトークンが失効したとき。
   *
   * **消す前に残す。** 以前はここで clearSession()（＝進行中セッションの参照）と
   * reset()（＝当日の入力）を無条件に捨てていた。失効は入力中でも起きるため、
   * 数十品目の入力が確認も再送手段もないまま消えていた。
   *
   * いまは
   *   1. 未送信キューを失効時点の shopCode へ紐付けて端末へ書く（noteAuthInvalidated）
   *   2. 作業中の入力を同じセッションの下書きとして書く（_saveDraft）
   *   3. その後でローカルの認証状態を捨てる
   * とし、同じ店舗へ再ログインしたときだけ 1 の再送と 2 の復元が走る。
   * 別店舗へログインした場合は useAuth の accountReset が旧店舗ぶんをまとめて捨てる。
   */
  setAuthInvalidatedHandler(() => {
    const lostShop = noteAuthInvalidated(shopCode.value)
    _flushDebouncedSavesToQueue(lostShop)
    _saveDraft(_rec(pendingSession.value).id)
    if (syncActive.value) { flags.hostCompletedLeave = true; leaveRoom() }
    clearAuthLocal()
    // pendingSession / 入力値は残す。同じ店舗へ戻れば同じセッションを完了し直せる。
    showToast('別の端末でログインされたため、この端末からはログアウトしました。入力内容はこの端末に残しています', 7000, 'warning')
    currentView.value = 'landing'
    console.warn('[App] auth invalidated; work preserved for shop:', lostShop)
  })
}

// 自分（このホスト）が起こした解散を示すマーカー。**boolean にしてはいけない。**
// 実 Worker の WS 解散（worker/src/RoomDO.js の `case 'dissolve'`）は
// **送信元ホストを dissolved 通知から除外する**ため、正常に解散できても
// このコールバックは呼ばれない。解散を中止（connection_changed）した場合も同じ。
// boolean だと true が残り続け、その後に別ルームへゲスト参加してそのルームが
// 解散されたとき「自分が解散した」と誤認し、session・在庫の片付けを飛ばす
// （別店舗のゲストデータが画面とメモリに残る。再レビュー6 §1）。
// 接続世代に紐づけて、新しい接続を張った時点で自動的に失効させる。
function _selfDissolveMarker() {
  let token: ReturnType<typeof captureSyncConnection> | null = null
  return {
    mark: (): void => { token = captureSyncConnection() },
    clear: (): void => { token = null },
    // 消費は1回だけ。**同じ接続で**届いた通知だけを「自分の解散」として扱う。
    consume: (): boolean => { const t = token; token = null; return !!t && !isSyncConnectionStale(t) },
  }
}

export function useRoomLifecycle(d: RoomLifecycleDeps) {
  const {
    currentView, showChat, showSync, guestReported, actNoun, continuousMode, onForceStop, _goHomeMain, showToast,
  } = d
  const { captureLifecycle, isLifecycleStale, clear: clearSession } = useSession()
  const { reset } = useInventory()
  const { clearConfig } = useConfig()
  const { isActive: syncActive, leaveRoom } = useSync()

  const { mark: _markSelfDissolve, clear: _clearSelfDissolve, consume: _consumeSelfDissolve } = _selfDissolveMarker()

  // ゲスト: ホストが完了してルームが閉じた { noun, name, count }
  const guestDone: Ref<GuestDone | null> = ref(null)

  // 解散の片付けはトーストを読ませてから行うため 3.5 秒遅らせる。
  // **その間に別セッション開始・アカウント切替が起きうる。** 無条件に実行すると、
  // 旧ルームのタイマーが現在の作業（session・入力・画面）を消す（再レビュー2 §3）。
  let _dissolvedTimer: ReturnType<typeof setTimeout> | undefined
  setDissolvedCallback(() => {
    showChat.value = false
    showSync.value = false
    const selfDissolved = _consumeSelfDissolve()
    if (!selfDissolved) {
      showToast('セッションが破棄されました', 4000, 'error')
      // セッション世代だけでは足りない。**同じ pendingSession のまま新しいルームを作る**
      // 経路（SyncModal は `begin()` を呼ばない）では世代が変わらず、旧ルームのタイマーが
      // 新ルームで使用中のセッション・在庫を消せる。同期接続の世代も併せて確認する。
      const origin     = captureLifecycle()
      const connection = captureSyncConnection()
      clearTimeout(_dissolvedTimer)
      _dissolvedTimer = setTimeout(() => {
        _dissolvedTimer = undefined
        if (isLifecycleStale(origin) || isSyncConnectionStale(connection)) {
          console.warn('[App] dissolved cleanup skipped; the session or connection changed while waiting')
          return
        }
        clearSession()
        reset()
        clearAuditLog()
        currentView.value = 'landing'
      }, 3500)
    } else {
      showToast('招待が終わりました', 2500)
    }
  })
  // 退出のトーストを出し分ける印（まとめ役の完了・新しい棚卸・失効で退出したときは「退出しました」を出さない）
  const flags: Flags = { hostCompletedLeave: false }
  _registerSessionEnded(d, flags, guestDone, _closeCompletedByOther)
  _registerAccountEnd(d, flags)

  setGuestLeaveCallback((reason) => {
    showSync.value = false
    showChat.value = false
    clearSession()
    reset()
    clearConfig()
    clearAuditLog()
    guestReported.value = false
    if (reason === 'guests_closed') {
      showToast('まとめ役がゲストの受付を止めたため、退室しました', 5000, 'warning')
    } else if (!flags.hostCompletedLeave) {
      showToast('退出しました', 2500, 'leave')
    }
    flags.hostCompletedLeave = false
    currentView.value = 'landing'
  })
  // ほかの人が完了したセッションを、この端末で閉じる。完了の記録はサーバーにあり、ホームの履歴で見える
  function _closeCompletedByOther(): void {
    const noun = actNoun.value
    flags.hostCompletedLeave = true
    if (syncActive.value) leaveRoom()
    if (continuousMode.value) onForceStop()
    clearSession()
    reset()
    clearAuditLog()
    showSync.value = false
    showChat.value = false
    showToast(`${noun}が完了しました`, 4000, 'join')
    _goHomeMain()
    sessionMode.value = 'stock'
  }

  onUnmounted(() => {
    clearTimeout(_dissolvedTimer)
    _dissolvedTimer = undefined
  })

  return { guestDone, _markSelfDissolve, _clearSelfDissolve }
}
