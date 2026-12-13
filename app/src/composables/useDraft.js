/**
 * 棚卸の下書き（セッションごとの在庫・備考・稼働時間・変更履歴を端末に置く）。App.vue から移した（TS-001 段階A）。
 * セッションを切り替えても・ブラウザが落ちても入力を失わないため。完了すると消え、
 * 完了したセッションを開き直したときは完了したときの姿（スナップショット）へ戻す。
 * 古い形（フラットな在庫・audit の無い下書き）も読む。
 */
import { watch } from 'vue'
import { useInventory, applyRemoteUpdate, mergeNotes } from './useInventory.js'
import { mergeAuditLog } from './useSync.js'
import { useHistory } from './useHistory.js'

export function useDraft({ currentView, pendingSession, activeTimer, auditLog, touchSession }) {
  const { inventory, itemNotes, filledCount, isCompleted } = useInventory()
  const { getSnapshotBySessionId } = useHistory()

  const _DRAFT_PREFIX = 'inv_draft_'

  function _saveDraft(sessionId) {
    if (!sessionId) return
    if (Object.keys(inventory).length === 0 && auditLog.length === 0) return
    try {
      localStorage.setItem(_DRAFT_PREFIX + sessionId, JSON.stringify({
        inv:      { ...inventory },
        notes:    { ...itemNotes },
        activeMs: activeTimer.activeMs.value,
        // 変更履歴はメモリにしか無い。下書きに入れておかないと、退室・再読込のたびに
        // そこまでの履歴が消え、完了時のスナップショットにも入らない。
        audit:    [...auditLog],
      }))
    } catch (_) {}
  }

  /**
   * 完了済みセッションを開き直したときの復元。
   *
   * 完了すると下書きは消える（`_clearDraft`）。同じ日の2回目の棚卸を「続きから」にする以上、
   * **完了したときの姿へ戻す**必要がある。スナップショットは sessionId で引けて、
   * 数量・変更履歴・稼働時間・誰が入れたかを全部持っているので、そこから戻す。
   *
   * 戻さないと、続きのはずが空の在庫と 0 分から始まり、完了したときに前の記録を
   * 上書きしてしまう（スナップショットは sessionId が正本キーなので、同じ枠に入る）。
   */
  function _restoreFromSnapshot(sessionId) {
    const snap = getSnapshotBySessionId(sessionId)
    if (!snap) return false
    if (typeof snap.activeMs === 'number') activeTimer.resume(snap.activeMs)
    mergeAuditLog(snap.auditLog)
    // 「誰が・いつ」は participants 側にしか無い。ここで品目へ引き直す
    const by = new Map()
    for (const p of snap.participants ?? []) {
      for (const it of p.items ?? []) by.set(it.item, { name: p.name, at: it.at })
    }
    mergeNotes(Object.fromEntries((snap.items ?? []).filter(it => it?.note).map(it => [it.item, { text: it.note, by: '', at: 0 }])))
    for (const it of snap.items ?? []) {
      if (it?.qty === null || it?.qty === undefined) continue
      const a = by.get(it.item)
      applyRemoteUpdate(it.item, it.qty, it.unit ?? '', a?.name ?? '', a?.at ?? snap.savedAt)
    }
    return true
  }

  function _restoreDraft(sessionId) {
    if (!sessionId) return
    try {
      const raw = localStorage.getItem(_DRAFT_PREFIX + sessionId)
      // 下書きが無い＝完了済みを開き直した。完了したときの姿へ戻す
      if (!raw) { _restoreFromSnapshot(sessionId); return }
      const saved = JSON.parse(raw)
      // 新形式 { inv, activeMs } と旧形式（フラットな inventory）の両対応
      const inv = saved.inv ?? saved
      if (typeof saved.activeMs === 'number') activeTimer.resume(saved.activeMs)
      // 変更履歴を先に戻す。applyRemoteUpdate は auditLog を触らないので二重にはならない。
      mergeAuditLog(saved.audit)
      mergeNotes(saved.notes)
      for (const [ingredient, entry] of Object.entries(inv)) {
        if (!entry || typeof entry.qty === 'undefined') continue
        applyRemoteUpdate(ingredient, entry.qty, entry.unit ?? '', entry.enteredBy ?? '', entry.updatedAt)
      }
    } catch (_) {}
  }

  // 変更履歴だけを下書きから戻す。
  // 起動時（再読込）は在庫を useInventory 側の保存から戻すので _restoreDraft を通らない。
  // auditLog はメモリにしか無いため、ここで戻さないと再読込のたびに履歴が空になる。
  function _restoreDraftAudit(sessionId) {
    if (!sessionId) return
    try {
      const raw = localStorage.getItem(_DRAFT_PREFIX + sessionId)
      if (!raw) return
      mergeAuditLog(JSON.parse(raw)?.audit)
    } catch (_) {}
  }

  function _clearDraft(sessionId) {
    if (!sessionId) return
    try { localStorage.removeItem(_DRAFT_PREFIX + sessionId) } catch (_) {}
  }

  // 入力中の品目数を D1 に保存（active）。直列化・確定後の無視は useSession が担当
  let _draftSaveTimer = null
  watch(filledCount, (count) => {
    if (currentView.value !== 'session' || isCompleted.value) return
    touchSession(count)
    // 在庫変更のたびに下書きをローカル保存（ブラウザクラッシュ時の保護）
    clearTimeout(_draftSaveTimer)
    _draftSaveTimer = setTimeout(() => {
      if (pendingSession.value?.id) _saveDraft(pendingSession.value.id)
    }, 2000)
  })

  return { _saveDraft, _restoreFromSnapshot, _restoreDraft, _restoreDraftAudit, _clearDraft }
}
