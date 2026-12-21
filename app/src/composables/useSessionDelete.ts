// ホームで棚卸を消す（下書き・手元の数・履歴の控えも消す）と、続きの無い途中の数を捨てる（App.vue から移した・TS-001 段階A）
import { useSession } from './useSession.js'
import { useInventory } from './useInventory.js'
import { useHistory } from './useHistory.js'
import { clearAuditLog } from './useSync.js'
import { deleteSnapshotFromD1 } from './useStore.js'

export function useSessionDelete({ _clearDraft, _blockedByCompletion }: { _clearDraft: (sessionId: string | null | undefined) => void, _blockedByCompletion: () => boolean }) {
  const { pendingSession, clear: clearSession } = useSession()
  const { inventory, isCompleted, reset } = useInventory()
  const { getSnapshotBySessionId, deleteSnapshotLocal } = useHistory()

  // セッション削除時は対応するスナップショット（分析データ）も削除する。
  // 残しておくと在庫分析の対象として選べてしまうため、履歴からも消す。
  function onDeleteSession(sessionId: string | null | undefined): void {
    // 完了要求の対象を、結果が出る前に破棄させない
    if (sessionId && sessionId === pendingSession.value?.id && _blockedByCompletion()) return
    _clearDraft(sessionId)
    if (!sessionId) return
    // この端末で開いていた棚卸を破棄したなら、手元の数も捨てる。残すと「途中で数が入っている」と
    // 品目の削除が止まり、次の棚卸にも混ざる（User報告 2026-10-27）
    // ホームへ戻ると pendingSession は外れるが数は残るので、セッションを開いていなければ（＝ホームで破棄）手元の数も捨てる。
    // 再開は reset() してから下書き／D1 から戻すので、ここで捨てても失わない。
    if (sessionId === pendingSession.value?.id) { clearSession(); reset(); clearAuditLog() }
    else if (!pendingSession.value?.id && !isCompleted.value) { reset(); clearAuditLog() }
    // sessionId をキーに消す。日付で消すと同じ日の別セッションまで巻き込む（F-001）。
    const snap = getSnapshotBySessionId(sessionId)
    if (snap) {
      deleteSnapshotLocal(sessionId)
      deleteSnapshotFromD1(sessionId).catch(() => {})
    }
  }
  // ホームで、続きのある棚卸がサーバーに1つも無いのに手元に途中の数が残っていたら捨てる（前の版で破棄した端末を直す）
  function onNoOpenStock(): void {
    if (pendingSession.value?.id || isCompleted.value || !Object.keys(inventory).length) return
    reset(); clearAuditLog()
  }

  return { onDeleteSession, onNoOpenStock }
}
