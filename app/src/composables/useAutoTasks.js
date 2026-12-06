// アプリが自動で登録するやること（はじめにやること・導線に入っていない品目・開きっぱなしの棚卸と発注）。
// 決め方は services/autoTasks.js。ここはサーバーの一覧を取り込めたあとで、管理者の端末だけが書く
//（同じ id で二重に作らないため。サーバーの行を知ってから決める）
import { shopCode } from './useStore.js'
import { isAdmin, isAuthenticated } from './useAuth.js'
import { localDateKey } from '../utils/localDate.js'
import { planAutoTasks, autoPrefix } from '../services/autoTasks.js'
import { autoTasksOf, addAutoTask, patchAutoTask, completeAutoTask } from './useTasks.js'

/** @param {{ hasItems: boolean, places: number, missing: number, staleStock?: object|null, staleOrder?: object|null }} st */
export function syncAutoTasks(st) {
  const code = shopCode.value
  if (!code || !isAuthenticated.value || !isAdmin.value) return []
  const today = localDateKey()
  const plan = planAutoTasks({ code, today, stamp: Date.now().toString(36), ...st }, autoTasksOf(autoPrefix(code)))
  for (const a of plan) {
    if (a.op === 'add') addAutoTask(a.id, today, a.text, a.note)
    else if (a.op === 'patch') patchAutoTask(a.id, a.fields)
    else completeAutoTask(a.id, a.fields)
  }
  return plan
}
