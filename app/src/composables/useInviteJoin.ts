/**
 * 招待リンクから入る（名前を訊いてルームへ参加・完了した棚卸なら結果を読むだけ）。App.vue から移した（TS-001 段階A）。
 * 招待のパラメータは参加が済むまで URL に残す（アプリ内ブラウザから別のブラウザへ移るときに要る）。
 */
import { ref, type Ref } from 'vue'
import { isRecord } from './configShape.js'
import { useSync, fetchRoomStatus, fetchRoomResult } from './useSync.js'
import { isAuthenticated } from './useAuth.js'
import { deviceName, setDeviceName, staffIdentity } from './useDeviceId.js'
import { canJoinRoom, FREE_DEVICE_LIMIT } from '../utils/planLimits.js'
import { sessionMode } from './sessionScreenState.js'

/**
 * 招待リンクのパラメータ（?store / ?room / ?s / ?type）をURLから外す。
 *
 * **参加が済むまで呼ばない。** LINE などのアプリ内ブラウザで開いた直後に
 * 「別のブラウザで開く」を選ぶと、渡されるのは受け取った元のリンクではなく
 * **いま表示しているURL**になる。起動直後に消していると、渡るのはパラメータの無いURLで、
 * 移った先のブラウザは名前入力に来ないままホーム（ホストとして開始）を出していた。
 * 招待は使い切るまでURLに残す。
 */
function _clearInviteParams(): void {
  if (typeof window === 'undefined' || typeof history?.replaceState !== 'function') return
  const url = new URL(window.location.href)
  let touched = false
  for (const key of ['room', 'store', 's', 'type']) {
    if (url.searchParams.has(key)) { url.searchParams.delete(key); touched = true }
  }
  if (!touched) return
  const q = url.searchParams.toString()
  history.replaceState(history.state, '', url.pathname + (q ? `?${q}` : ''))
}

export function useInviteJoin({ currentView, guestResult, guestResultError, openUpgrade, showToast }: {
  currentView: Ref<string>,
  guestResult: Ref<Record<string, unknown> | null>,
  guestResultError: Ref<string>,
  openUpgrade: (reason: string) => void,
  showToast: (msg: string, duration?: number, type?: string) => void,
}) {
  const { state: syncState, participantList, joinRoom } = useSync()

  // ── ルーム参加前の名前設定 ────────────────────────────────────────────────────
  const pendingJoinCode      = ref<string | null>(null)
  const pendingJoinSessionId = ref<unknown>(null)  // 招待リンクのセッションID（鍵）
  const pendingJoinType      = ref<'stock' | 'order'>('stock') // 参加先ルームの種類（棚卸/発注）
  const showNameModal    = ref(false)
  const pendingName      = ref('')
  const pendingNameError = ref(false)

  function _askNameAndJoin(code: string, joinSessionId: unknown = null, type: unknown = 'stock'): void {
    pendingJoinCode.value      = code
    pendingJoinSessionId.value = joinSessionId
    pendingJoinType.value      = type === 'order' ? 'order' : 'stock'
    pendingName.value      = deviceName.value || ''
    pendingNameError.value = false
    // スタッフは本人の名前で入る（名前を訊かない・段 2-2）
    if (staffIdentity.value) { onConfirmName(); return }
    showNameModal.value    = true
  }

  // セッションID付きリンク（?store=CODE&s=SID）の入口
  // まずライブ参加を試み、対象セッションが非アクティブなら完了結果を読み取り専用で表示する。
  async function _enterStoreLink(code: string, sessionId: string, type = 'stock'): Promise<void> {
    const status = await fetchRoomStatus(code, type, sessionId).catch(() => null)
    if (isRecord(status) && status['isActive'] && status['sessionId'] === sessionId) {
      _askNameAndJoin(code, sessionId, type)   // ライブ中: ルームに参加（鍵を渡す）
      return
    }
    // 完了後: D1 スナップショットから金額抜きの結果を取得
    const got = await fetchRoomResult(code, sessionId)
    const result = isRecord(got) ? got : null
    guestResult.value      = result
    guestResultError.value = result ? '' : 'この棚卸の閲覧期間が終了したか、まだ完了していません。'
    currentView.value      = 'guest-result'
  }

  // 結果ビューを閉じる。ここで招待パラメータを外さないと、リロードのたびに結果へ戻る。
  function onLeaveGuestResult(): void {
    _clearInviteParams()
    currentView.value = isAuthenticated.value ? 'sessions' : 'landing'
  }

  async function onConfirmName(): Promise<void> {
    const name = pendingName.value.trim()
    if (!name) {
      pendingNameError.value = true
      return
    }
    pendingNameError.value = false
    if (!staffIdentity.value) setDeviceName(name)
    showNameModal.value   = false
    const code            = pendingJoinCode.value
    const joinSid         = pendingJoinSessionId.value
    const joinType        = pendingJoinType.value
    pendingJoinCode.value = null
    pendingJoinSessionId.value = null

    // Free プラン: 2台制限チェック（ルーム参加前に参加者数を確認）
    if (!canJoinRoom(participantList.value.length)) {
      openUpgrade(`現在${participantList.value.length}台接続中です。無料プランは${FREE_DEVICE_LIMIT}台まで接続できます。`)
      currentView.value = 'landing'
      return
    }

    sessionMode.value     = joinType === 'order' ? 'order' : 'stock'
    currentView.value     = 'session'
    try {
      await joinRoom(code ?? '', joinSid, joinType)
      _clearInviteParams()   // 参加できた。招待はもう使い切ったのでURLから外す
      const isRejoined = syncState.mode === 'hosting'
      showToast(
        isRejoined ? 'まとめ役として再接続しました' : '参加しました',
        3000, 'join'
      )
    } catch {
      // state.error に具体的なエラーメッセージがあれば使用する
      showToast(syncState.error || '参加できませんでした', 5000, 'error')
      currentView.value = 'landing'
    }
  }

  function onCancelNameModal(): void {
    showNameModal.value   = false
    pendingJoinCode.value = null
  }

  return {
    showNameModal, pendingName, pendingNameError,
    _clearInviteParams, _askNameAndJoin, _enterStoreLink, onLeaveGuestResult, onConfirmName, onCancelNameModal,
  }
}
