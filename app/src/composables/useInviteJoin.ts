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

/** 状態と、使う他の composable */
function _inviteJoinSetup({ currentView, guestResult, guestResultError, openUpgrade, showToast }: {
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
  return {
    currentView, guestResult, guestResultError, openUpgrade, showToast, syncState, participantList, joinRoom, pendingJoinCode,
    pendingJoinSessionId, pendingJoinType, showNameModal, pendingName, pendingNameError,
  }
}
type InviteJoinAx = ReturnType<typeof _inviteJoinSetup>

function _askNameAndJoin(ax: InviteJoinAx, code: string, joinSessionId: unknown = null, type: unknown = 'stock'): void {
  ax.pendingJoinCode.value      = code
  ax.pendingJoinSessionId.value = joinSessionId
  ax.pendingJoinType.value      = type === 'order' ? 'order' : 'stock'
  ax.pendingName.value      = deviceName.value || ''
  ax.pendingNameError.value = false
  // スタッフは本人の名前で入る（名前を訊かない・段 2-2）
  if (staffIdentity.value) { onConfirmName(ax); return }
  ax.showNameModal.value    = true
}

// セッションID付きリンク（?store=CODE&s=SID）の入口
// まずライブ参加を試み、対象セッションが非アクティブなら完了結果を読み取り専用で表示する。
async function _enterStoreLink(ax: InviteJoinAx, code: string, sessionId: string, type = 'stock'): Promise<void> {
  const status = await fetchRoomStatus(code, type, sessionId).catch(() => null)
  if (isRecord(status) && status['isActive'] && status['sessionId'] === sessionId) {
    _askNameAndJoin(ax, code, sessionId, type)   // ライブ中: ルームに参加（鍵を渡す）
    return
  }
  // 完了後: D1 スナップショットから金額抜きの結果を取得
  const got = await fetchRoomResult(code, sessionId)
  const result = isRecord(got) ? got : null
  ax.guestResult.value      = result
  ax.guestResultError.value = result ? '' : 'この棚卸の閲覧期間が終了したか、まだ完了していません。'
  ax.currentView.value      = 'guest-result'
}

// 結果ビューを閉じる。ここで招待パラメータを外さないと、リロードのたびに結果へ戻る。
function onLeaveGuestResult(ax: InviteJoinAx): void {
  _clearInviteParams()
  ax.currentView.value = isAuthenticated.value ? 'sessions' : 'landing'
}

async function onConfirmName(ax: InviteJoinAx): Promise<void> {
  const name = ax.pendingName.value.trim()
  if (!name) {
    ax.pendingNameError.value = true
    return
  }
  ax.pendingNameError.value = false
  if (!staffIdentity.value) setDeviceName(name)
  ax.showNameModal.value   = false
  const code            = ax.pendingJoinCode.value
  const joinSid         = ax.pendingJoinSessionId.value
  const joinType        = ax.pendingJoinType.value
  ax.pendingJoinCode.value = null
  ax.pendingJoinSessionId.value = null

  // Free プラン: 2台制限チェック（ルーム参加前に参加者数を確認）
  if (!canJoinRoom(ax.participantList.value.length)) {
    ax.openUpgrade(`現在${ax.participantList.value.length}台接続中です。無料プランは${FREE_DEVICE_LIMIT}台まで接続できます。`)
    ax.currentView.value = 'landing'
    return
  }

  sessionMode.value     = joinType === 'order' ? 'order' : 'stock'
  ax.currentView.value     = 'session'
  try {
    await ax.joinRoom(code ?? '', joinSid, joinType)
    _clearInviteParams()   // 参加できた。招待はもう使い切ったのでURLから外す
    const isRejoined = ax.syncState.mode === 'hosting'
    ax.showToast(
      isRejoined ? 'まとめ役として再接続しました' : '参加しました',
      3000, 'join'
    )
  } catch {
    // state.error に具体的なエラーメッセージがあれば使用する
    ax.showToast(ax.syncState.error || '参加できませんでした', 5000, 'error')
    ax.currentView.value = 'landing'
  }
}

function onCancelNameModal(ax: InviteJoinAx): void {
  ax.showNameModal.value   = false
  ax.pendingJoinCode.value = null
}

export function useInviteJoin(...args: Parameters<typeof _inviteJoinSetup>) {
  const ax = _inviteJoinSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: InviteJoinAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  return {
    showNameModal: ax.showNameModal, pendingName: ax.pendingName, pendingNameError: ax.pendingNameError, _clearInviteParams,
    _askNameAndJoin: bind(_askNameAndJoin), _enterStoreLink: bind(_enterStoreLink), onLeaveGuestResult: bind(onLeaveGuestResult),
    onConfirmName: bind(onConfirmName), onCancelNameModal: bind(onCancelNameModal),
  }
}
