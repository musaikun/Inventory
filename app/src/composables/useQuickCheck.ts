// ホームの本日の状況で、○ を押してその場で済みにする・直後に元に戻す（HomeTop から分けた）。
// ○ でその場で済みにできるのは、ふつうのやること（自分が付けられるもの）と進行中だけ。定期は開いて付ける。
// 進行中も ○ で済みにできる（サブタスク＝手順が残っていれば確かめる・User 2026-12-07）
import { ref, onUnmounted } from 'vue'
import { isMarkedByMe, aliveTasks, toggleTask, canToggleTask, canProgress, finishProgress, reopenProgress } from './useTasks.js'
import { askConfirm } from './askConfirm.js'
import { isRecord } from './configShape'
import { clearUndoBar } from './undoBar.js'

/** 本日の状況の1行（services/homeStatus.js の行のうち、ここで読むところ） */
export interface QuickRow {
  key: string
  title: string
  ref?: { type?: string, id?: string } | null
}
interface Undo { title: string, back: () => unknown }

// 生きているやることから ID で探す
function _findTask(id: unknown): Record<string, unknown> | null {
  const list: readonly unknown[] = aliveTasks.value
  const t = list.find(x => isRecord(x) && x.id === id)
  return isRecord(t) ? t : null
}

export function useQuickCheck(openItem: (ref: QuickRow['ref']) => void) {
  const _taskOf = (r: QuickRow) => (r.ref?.type === 'task' || r.ref?.type === 'progress' ? _findTask(r.ref.id) : null)
  const _isProg = (r: QuickRow) => r.ref?.type === 'progress'
  const quickable = (r: QuickRow) => { const t = _taskOf(r); return !!t && (_isProg(r) ? canProgress(t) : canToggleTask(t)) }
  const undoOf = ref<Undo | null>(null)
  let _undoT: ReturnType<typeof setTimeout> | undefined
  /** 前の「元に戻す」を引っ込める。何かに✓を付け始めたら呼ぶ（違う業務を戻さない・UX-01 の回復） */
  function clearUndo() { undoOf.value = null; clearTimeout(_undoT); clearUndoBar() }
  function offerUndo(title: string, back: () => unknown) {
    clearUndo()
    undoOf.value = { title, back }
    _undoT = setTimeout(clearUndo, 4000)
  }
  /** 共有のほか（自分のみ・全員完了）の✓。保存できたら「元に戻す」を出す */
  async function checkOther(title: string, mark: () => Promise<boolean>, back: () => unknown) {
    clearUndo()
    if (await mark() && alive) offerUndo(title, back)
  }
  let alive = true
  // ○を押したら、その場で✓が弾み、カードが緑に光ってから消える（済んだ感・User 2026-12-06）。音は toggleTask・finishProgress が鳴らす
  const doneKeys = ref(new Set<string>())
  const pending = new Map<string, ReturnType<typeof setTimeout>>()
  async function quickCheck(r: QuickRow) {
    const t = _taskOf(r)
    if (!t || !quickable(r)) { openItem(r.ref); return }
    if (doneKeys.value.has(r.key)) return
    const prog = _isProg(r)
    if (prog) {
      const steps: unknown = t.steps ?? []
      const left = Array.isArray(steps) ? steps.filter(x => !(isRecord(x) && x.done)).length : 0
      if (left && !await askConfirm({ title: 'サブタスクが終わっていません', body: `「${t.text}」のサブタスクが ${left}件 残っています。このまま済みにしますか？`, ok: '済みにする' })) return
    }
    if (doneKeys.value.has(r.key)) return
    clearUndo()
    doneKeys.value.add(r.key)
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    const go = () => {
      pending.delete(r.key)
      doneKeys.value.delete(r.key)
      const latest = _findTask(t.id)
      if (!latest || latest.doneAt || (latest.assign === 'all' && isMarkedByMe(latest))) return
      if (!(prog ? finishProgress(t.id) : toggleTask(t.id))) return
      offerUndo(r.title, () => _reopen(t.id, prog))
    }
    if (reduce || import.meta.env.MODE === 'test') go()
    else pending.set(r.key, setTimeout(go, 300))
  }
  function _reopen(id: unknown, prog: boolean) {
    const t = _findTask(id)
    if (!t || !(t.assign === 'all' ? isMarkedByMe(t) : t.doneAt)) return
    if (prog) reopenProgress(t.id)
    else if (canToggleTask(t)) toggleTask(t.id)
  }
  function undoCheck() {
    const u = undoOf.value
    clearUndo()
    u?.back()
  }
  onUnmounted(() => { alive = false; pending.forEach(timer => clearTimeout(timer)); clearTimeout(_undoT) })
  return { quickable, quickCheck, undoOf, undoCheck, clearUndo, checkOther, doneKeys }
}
