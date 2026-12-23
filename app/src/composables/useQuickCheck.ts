// ホームの本日の状況で、○ を押してその場で済みにする・直後に元に戻す（HomeTop から分けた）。
// ○ でその場で済みにできるのは、ふつうのやること（自分が付けられるもの）と進行中だけ。定期は開いて付ける。
// 進行中も ○ で済みにできる（子タスク＝手順が残っていれば確かめる・User 2026-12-07）
import { ref, onUnmounted } from 'vue'
import { isMarkedByMe, aliveTasks, toggleTask, canToggleTask, canProgress, finishProgress, reopenProgress } from './useTasks.js'
import { askConfirm } from './askConfirm.js'
import { isRecord } from './configShape'

/** 本日の状況の1行（services/homeStatus.js の行のうち、ここで読むところ） */
export interface QuickRow {
  key: string
  title: string
  ref?: { type?: string, id?: string } | null
}
interface Undo { id: unknown, title: string, prog: boolean }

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
      if (left && !await askConfirm({ title: '子タスクが終わっていません', body: `「${t.text}」の子タスクが ${left}件 残っています。このまま済みにしますか？`, ok: '済みにする' })) return
    }
    if (doneKeys.value.has(r.key)) return
    doneKeys.value.add(r.key)
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    const go = () => {
      pending.delete(r.key)
      doneKeys.value.delete(r.key)
      const latest = _findTask(t.id)
      if (!latest || latest.doneAt || (latest.assign === 'all' && isMarkedByMe(latest))) return
      if (!(prog ? finishProgress(t.id) : toggleTask(t.id))) return
      undoOf.value = { id: t.id, title: r.title, prog }
      clearTimeout(_undoT); _undoT = setTimeout(() => { undoOf.value = null }, 4000)
    }
    if (reduce || import.meta.env.MODE === 'test') go()
    else pending.set(r.key, setTimeout(go, 300))
  }
  function undoCheck() {
    const u = undoOf.value
    undoOf.value = null; clearTimeout(_undoT)
    const t = u && _findTask(u.id)
    if (!u || !t || !(t.assign === 'all' ? isMarkedByMe(t) : t.doneAt)) return
    if (u.prog) reopenProgress(t.id)
    else if (canToggleTask(t)) toggleTask(t.id)
  }
  onUnmounted(() => { pending.forEach(timer => clearTimeout(timer)); clearTimeout(_undoT) })
  return { quickable, quickCheck, undoOf, undoCheck, doneKeys }
}
