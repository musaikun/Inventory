/** 業務1件への操作（担当・再対応・開始・終了など）を送る。版と人が変わっていたら送らず、終わったら一覧を取り直す（UX-001） */
import { ref } from 'vue'
import { shopCode } from './storeShopCode.js'
import { currentStaff } from './useAuth.js'
import { isTaskSyncing, pullTasks, type Task } from './useTasks.js'
import { useToast } from './useToast.js'
import { apiFetch, ApiError } from '../utils/api.js'

export interface TaskActionInput { reason?: string, due?: string, targetId?: string }
export function useTaskAction() {
  const busy = ref(false)
  const { toastMsg, toastShow, toastType, showToast } = useToast()
  /** input は送る直前に訊いてもよい（null なら取りやめ） */
  async function act(get: () => Task | null | undefined, op: string, done: string, input: TaskActionInput | (() => Promise<TaskActionInput | null>) = {}): Promise<boolean> {
    const t = get(), code = shopCode.value, staff = currentStaff.value
    if (!t?.updatedAt || !code || busy.value) return false
    const { id, updatedAt } = t
    if (!navigator.onLine || isTaskSyncing(id)) { showToast('通信と保存が完了してからお試しください'); return false }
    const same = () => code === shopCode.value && staff === currentStaff.value
    busy.value = true
    let ok = false
    try {
      const more = typeof input === 'function' ? await input() : input
      const now = get()
      if (!more || !same() || now?.id !== id || now.updatedAt !== updatedAt) return false
      try {
        await apiFetch(`/store/${code}/tasks`, { method: 'POST', body: JSON.stringify({ claimTaskId: id, expectedAt: updatedAt, assignmentAction: op, ...more }) })
        ok = true
        showToast(done, 2200, 'success')
      } catch (e) {
        showToast(e instanceof ApiError && e.status === 409 ? '担当や内容が更新されました' : '変更を確認できませんでした', 3000, 'error')
      }
      if (same() && !await pullTasks()) showToast('最新の業務を取得できません。再読み込みしてください', 3500, 'warning')
      return ok
    } finally { busy.value = false }
  }
  return { busy, act, toastMsg, toastShow, toastType }
}
