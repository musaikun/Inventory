// 業務のリマインド（本人の端末へ、選んだ日時に通知。UX-001・User 2026-12-28）。サーバーが持ち、時間が来たら送る
import { computed, ref } from 'vue'
import { shopCode } from './storeShopCode.js'
import { currentStaff } from './useAuth.js'
import { reminderOk } from './taskFeatures.js'
import { isRecord } from './configShape.js'
import { apiFetch } from '../utils/api.js'
import { localDateKey } from '../utils/localDate.js'

const _scope = () => `${shopCode.value}/${currentStaff.value ? currentStaff.value.id : 'owner'}`
const _path = () => `/store/${shopCode.value}/reminders`
const _got = ref<{ scope: string, at: Record<string, string> }>({ scope: '', at: {} })   // 店・人が替わったら前の人の分を見せない
const _mine = computed(() => (_got.value.scope === _scope() ? _got.value.at : {}))
/** この業務のリマインドの日時（ISO）。無い・過ぎた（もう届いた）ものは '' */
export const reminderAt = (taskId: string, now = Date.now()): string => { const at = _mine.value[taskId]; return at && Date.parse(at) > now ? at : '' }

export async function loadReminders(): Promise<void> {
  if (!reminderOk.value) return
  const scope = _scope()
  try {
    const r = await apiFetch(_path(), { cache: 'no-store' })
    if (scope !== _scope() || !isRecord(r) || !Array.isArray(r.reminders)) return
    const at: Record<string, string> = {}
    for (const x of r.reminders) if (isRecord(x) && typeof x.taskId === 'string' && typeof x.at === 'string') at[x.taskId] = x.at
    _got.value = { scope, at }
  } catch { /* 読めなければ出さない。保存のときに理由が出る */ }
}
/** at が null なら取り消し。失敗は投げる */
export async function setReminder(taskId: string, at: string | null): Promise<void> {
  const scope = _scope()
  await apiFetch(_path(), { method: 'POST', body: JSON.stringify({ taskId, at }) })
  if (scope !== _scope()) return
  const next = { ..._mine.value }
  if (at) next[taskId] = at
  else delete next[taskId]
  _got.value = { scope, at: next }
}

const _hm = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
/** 「今日 15:00」「明日 9:00」「1/5 9:00」 */
export function whenText(at: string | Date, now = new Date()): string {
  const d = new Date(at), key = localDateKey(d)
  const tomorrow = localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))
  return `${key === localDateKey(now) ? '今日' : key === tomorrow ? '明日' : `${d.getMonth() + 1}/${d.getDate()}`} ${_hm(d)}`
}
export interface RemindChoice { label: string, at: Date }
/** 何のリマインドか。once: 繰り返しの業務（その回の1度だけ届くと断る） */
export interface RemindTarget { id: string, date?: string | null, dueTime?: string | null, once?: boolean }
/** 押すだけの候補（3つ）。業務に時刻があれば、その30分前とその時刻を先に */
export function remindChoices(t: Omit<RemindTarget, 'id'>, now = new Date()): RemindChoice[] {
  const out: RemindChoice[] = []
  if (t.date && t.dueTime) {
    const due = new Date(`${t.date}T${t.dueTime}:00`)
    out.push({ label: '30分前', at: new Date(due.getTime() - 30 * 60_000) }, { label: 'その時刻', at: due })
  }
  const hour = new Date(Math.ceil((now.getTime() + 3600_000) / 300_000) * 300_000)   // 5分に切り上げる
  out.push({ label: '1時間後', at: hour }, { label: '明日の朝', at: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9) })
  return out.filter(c => c.at.getTime() > now.getTime()).slice(0, 3)
}
