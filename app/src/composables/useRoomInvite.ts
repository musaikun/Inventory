// 招待を始める: ルームを作り、D1 の棚卸（発注）を決めて知らせる。
// 決め方: ルームの棚卸と続きの棚卸が同じなら再接続（知らせない）。そうでなければ
// ログイン中で続きがあり、まだ終えていなければ続きを使う（途中なら進行中に戻す）。無ければ新しく作る。
import { ref } from 'vue'
import { useSync } from './useSync.js'
import { isAuthenticated, createSession } from './useAuth.js'
import { useSession } from './useSession.js'
import { isRecord } from './configShape'

export interface NewSessionEvent { sessionId: string; isResume: boolean }

interface Options {
  roomType: () => string
  isInventoryCompleted: () => boolean
  onNewSession: (e: NewSessionEvent) => void
}

const isActiveExists = (e: unknown): boolean => isRecord(e) && e.code === 'active_exists'
/** 作れなくても ID 無しで続ける。進行中の棚卸があるときだけは始めない */
function _createFailed(e: unknown): void {
  if (isActiveExists(e)) throw e
  console.warn('[SyncModal] D1 session create failed:', e instanceof Error ? e.message : e)
}
const idOf = (v: unknown): string => (isRecord(v) && typeof v.id === 'string' ? v.id : '')

export function useRoomInvite({ roomType, isInventoryCompleted, onNewSession }: Options) {
  const { pendingSession, markActive, begin } = useSession()
  const { state, createRoom, leaveRoom } = useSync()
  const createError = ref('')

  /** ルームを作れたら true（作れなければ理由を createError に） */
  async function startInvite(): Promise<boolean> {
    createError.value = ''
    try {
      await createRoom(roomType())

      // DO のセッション ID と D1 の pendingSession.id が一致する場合のみ「再接続」扱い。
      // isSessionActive だけで判断すると、ホストが一覧へ戻って新しいセッションを開始した後も
      // 旧セッションが非 session_end のまま残っているケースで session_start がスキップされ
      // 在庫汚染が発生するため、セッション ID での一致確認が必要。
      const pending: unknown = pendingSession.value
      const doSessionId = state.sessionId           // joined 処理後に更新済み
      const d1SessionId = idOf(pending)
      const isReconnect = state.isSessionActive && !!doSessionId && doSessionId === d1SessionId

      if (!isReconnect) {
        let sessionId = ''
        const useExisting = isAuthenticated.value
          && d1SessionId
          && !isInventoryCompleted()

        if (useExisting && isRecord(pending)) {
          sessionId = d1SessionId
          if (pending.status === 'incomplete') {
            await markActive(typeof pending.itemCount === 'number' ? pending.itemCount : 0)
          }
        } else if (isAuthenticated.value) {
          try {
            const sess: unknown = await createSession(roomType())
            begin(sess)
            sessionId = idOf(sess)
          } catch (e) {
            _createFailed(e)
          }
        }

        onNewSession({ sessionId, isResume: false })
      }
      return true
    } catch (e) {
      // 別の端末で棚卸が始まっていた: 保存先の無い棚卸を始めない（進行中は店に1つ）
      if (isActiveExists(e)) {
        leaveRoom()
        createError.value = '進行中の棚卸があります。ホームの「棚卸」から続きを再開してください'
        return false
      }
      createError.value = state.error || '招待を始められませんでした'
      return false
    }
  }

  return { createError, startInvite }
}
