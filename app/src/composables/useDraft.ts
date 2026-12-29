/**
 * 棚卸の下書き（セッションごとの在庫・備考・稼働時間・変更履歴を端末に置く）。App.vue から移した（TS-001 段階A）。
 * セッションを切り替えても・ブラウザが落ちても入力を失わないため。完了すると消え、
 * 完了したセッションを開き直したときは完了したときの姿（スナップショット）へ戻す。
 * 古い形（フラットな在庫・audit の無い下書き）も読む。
 */
import { watch, type Ref } from 'vue'
import { isRecord } from './configShape.js'
import type { useActiveTimer } from './useActiveTimer.js'
import { useInventory, applyRemoteUpdate, mergeNotes } from './useInventory.js'
import { mergeAuditLog } from './useSync.js'
import { useHistory } from './useHistory.js'
import { draftKey, encodeDraft, readDraft } from '../utils/draftShape.js'

const _list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
// セッションの ID は文字で持つが、受ける側は unknown（下書きの名前は文字にしてつなぐ。前と同じ）
const _key = (sessionId: unknown): string => draftKey(String(sessionId))

/** 状態と、使う他の composable */
function _draftSetup({ currentView, pendingSession, activeTimer, auditLog, touchSession }: {
  currentView: Ref<string>,
  pendingSession: Readonly<Ref<unknown>>,
  activeTimer: Pick<ReturnType<typeof useActiveTimer>, 'activeMs' | 'resume'>,
  auditLog: readonly unknown[],
  touchSession: (count: number) => unknown,
}) {
  // 動くたびに変わる値（画面には出さない）。関数どうしで同じものを読み書きする
  const lv: { _draftSaveTimer: ReturnType<typeof setTimeout> | undefined } = {
    _draftSaveTimer: undefined,
  }
  const { inventory, itemNotes, filledCount, isCompleted } = useInventory()
  const { getSnapshotBySessionId } = useHistory()
  return {
    currentView, pendingSession, activeTimer, auditLog, touchSession, inventory, itemNotes, filledCount, isCompleted, getSnapshotBySessionId,
    lv,
  }
}
type DraftAx = ReturnType<typeof _draftSetup>

function _saveDraft(ax: DraftAx, sessionId: unknown): void {
  if (!sessionId) return
  if (Object.keys(ax.inventory).length === 0 && ax.auditLog.length === 0) return
  try {
    localStorage.setItem(_key(sessionId), encodeDraft({
      inv:      { ...ax.inventory },
      notes:    { ...ax.itemNotes },
      activeMs: ax.activeTimer.activeMs.value,
      // 変更履歴はメモリにしか無い。下書きに入れておかないと、退室・再読込のたびに
      // そこまでの履歴が消え、完了時のスナップショットにも入らない。
      audit:    [...ax.auditLog],
    }))
  } catch { /* 端末に保存できない・読めないときは諦める */ }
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
// スナップショットは端末の履歴（useHistory）から。中身は unknown で受けて読む（参加者・品目の行が記録でなければ読み飛ばす）
function _restoreFromSnapshot(ax: DraftAx, sessionId: unknown): boolean {
  const snap: unknown = ax.getSnapshotBySessionId(sessionId)
  if (!isRecord(snap)) return false
  const activeMs = snap['activeMs']
  if (typeof activeMs === 'number') ax.activeTimer.resume(activeMs)
  mergeAuditLog(snap['auditLog'])
  // 「誰が・いつ」は participants 側にしか無い。ここで品目へ引き直す
  const by = new Map<unknown, { name: unknown, at: unknown }>()
  for (const p of _list(snap['participants'])) {
    if (!isRecord(p)) continue
    for (const it of _list(p['items'])) if (isRecord(it)) by.set(it['item'], { name: p['name'], at: it['at'] })
  }
  const items = _list(snap['items']).filter(isRecord)
  mergeNotes(Object.fromEntries(items.filter(it => it['note']).map(it => [String(it['item']), { text: it['note'], by: '', at: 0 }])))
  for (const it of items) {
    if (it['qty'] === null || it['qty'] === undefined) continue
    const a = by.get(it['item'])
    applyRemoteUpdate(String(it['item']), it['qty'], it['unit'] ?? '', a?.name ?? '', a?.at ?? snap['savedAt'])
  }
  return true
}

function _restoreDraft(ax: DraftAx, sessionId: unknown): void {
  if (!sessionId) return
  try {
    const raw = localStorage.getItem(_key(sessionId))
    // 下書きが無い＝完了済みを開き直した。完了したときの姿へ戻す
    if (!raw) { _restoreFromSnapshot(ax, sessionId); return }
    // 新形式 { inv, activeMs } と旧形式（フラットな inventory）の両対応（utils/draftShape.ts）
    const saved = readDraft(raw)
    if (!saved) return
    if (saved.activeMs !== null) ax.activeTimer.resume(saved.activeMs)
    // 変更履歴を先に戻す。applyRemoteUpdate は auditLog を触らないので二重にはならない。
    mergeAuditLog(saved.audit)
    mergeNotes(saved.notes)
    for (const it of saved.items) {
      applyRemoteUpdate(it.name, it.qty, it.unit ?? '', it.enteredBy ?? '', it.updatedAt)
    }
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

// 変更履歴だけを下書きから戻す。
// 起動時（再読込）は在庫を useInventory 側の保存から戻すので _restoreDraft を通らない。
// auditLog はメモリにしか無いため、ここで戻さないと再読込のたびに履歴が空になる。
function _restoreDraftAudit(sessionId: unknown): void {
  if (!sessionId) return
  try {
    const raw = localStorage.getItem(_key(sessionId))
    if (!raw) return
    const saved = readDraft(raw)
    if (saved) mergeAuditLog(saved.audit)
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

function _clearDraft(sessionId: unknown): void {
  if (!sessionId) return
  try { localStorage.removeItem(_key(sessionId)) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

export function useDraft(...args: Parameters<typeof _draftSetup>) {
  const ax = _draftSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: DraftAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  watch(ax.filledCount, (count) => {
    if (ax.currentView.value !== 'session' || ax.isCompleted.value) return
    ax.touchSession(count)
    // 在庫変更のたびに下書きをローカル保存（ブラウザクラッシュ時の保護）
    clearTimeout(ax.lv._draftSaveTimer)
    ax.lv._draftSaveTimer = setTimeout(() => {
      const s = ax.pendingSession.value
      const id = isRecord(s) ? s['id'] : undefined
      if (id) _saveDraft(ax, id)
    }, 2000)
  })
  return {
    _saveDraft: bind(_saveDraft), _restoreFromSnapshot: bind(_restoreFromSnapshot), _restoreDraft: bind(_restoreDraft), _restoreDraftAudit,
    _clearDraft,
  }
}
