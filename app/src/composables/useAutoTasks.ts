// アプリが自動で登録するやること（はじめにやること・導線に入っていない品目・開きっぱなしの棚卸と発注）。
// 決め方は services/autoTasks.ts。ここはサーバーの一覧を取り込めたあとで、管理者の端末だけが書く
//（同じ id で二重に作らないため。サーバーの行を知ってから決める）
import { shopCode } from './useStore.js'
import { isAdmin, isAuthenticated } from './useAuth.js'
import { localDateKey } from '../utils/localDate.js'
import { planAutoTasks, autoPrefix } from '../services/autoTasks.js'
import { autoState } from './autoTaskState.js'
import { autoTasksOf, addAutoTask, patchAutoTask, completeAutoTask } from './useTasks.js'

/** 決め方（planAutoTasks）へ渡す今の様子。店・日付・印はここで足す */
export type AutoTaskState = Omit<Parameters<typeof planAutoTasks>[0], 'code' | 'today' | 'stamp'>

export function syncAutoTasks(st: AutoTaskState) {
  const code = shopCode.value
  if (!code || !isAuthenticated.value || !isAdmin.value) return []
  const today = localDateKey()
  const now = { code, today, stamp: Date.now().toString(36), ...st }
  autoState.value = now
  const plan = planAutoTasks(now, autoTasksOf(autoPrefix(code)))
  for (const a of plan) {
    if (a.op === 'add') addAutoTask(a.id, today, a.text, a.note)
    else if (a.op === 'patch') patchAutoTask(a.id, a.fields)
    else completeAutoTask(a.id, a.fields)
  }
  return plan
}
