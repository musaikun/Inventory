// 繰り返し（チェック表）の詳細の操作（UX-001）。タスクの分は taskActions.ts
import { canUnmark, markChecklistItem, newItemId, saveChecklist, type Checklist } from './useChecklists.js'
import { staffNames } from './useAuth.js'
import { askConfirm } from './askConfirm.js'
import { isRecord } from './configShape.js'
import type { SlotRun } from '../services/checklistSchedule.js'

const _items = (cl: Checklist) => (Array.isArray(cl.items) ? cl.items.filter(isRecord) : [])

/** この回を済みにする。項目が2つ以上残っていれば確かめてから、残りの全部に✓を付ける */
export async function finishRun(run: SlotRun): Promise<void> {
  const left = run.items.filter(it => !run.marks[it.id])
  if (left.length > 1 && !await askConfirm({ title: `残りの${left.length}項目も済みにしますか？`, body: left.map(it => it.text).join('・'), ok: '済みにする' })) return
  for (const it of left) await markChecklistItem(run.cl, { date: run.date, slot: run.slot }, it.id, 'done')
}
/** 付けた✓を全部外せるか（1つでも外せない人の印があれば、項目ごとに外す） */
export const canReopenRun = (run: SlotRun): boolean => Object.values(run.marks).every(canUnmark)
export async function reopenRun(run: SlotRun): Promise<void> {
  const on = run.items.filter(it => run.marks[it.id])
  if (on.length > 1 && !await askConfirm({ title: `${on.length}項目の済みを戻しますか？`, ok: '済みを戻す' })) return
  for (const it of on) await markChecklistItem(run.cl, { date: run.date, slot: run.slot }, it.id, null)
}

export const whoOfRoutine = (cl: Checklist): string => (cl.assign === 'person' && cl.assigneeId ? `p:${String(cl.assigneeId)}` : 'anyone')
/** 選んだ日に1回ずつ作る（時刻は見ている回、無ければ元の時刻） */
export async function copyRoutine(cl: Checklist, slot: string, { dates, who }: { dates: string[], who: string }): Promise<number> {
  const pid = who.startsWith('p:') ? who.slice(2) : null
  const name = pid ? staffNames.value.find(p => p.id === pid)?.name || cl.assigneeName || '' : null
  for (const d of dates) {
    await saveChecklist({
      name: cl.name, items: _items(cl).map(x => ({ id: newItemId(), text: x.text })), repeat: 'none', repeatDays: null, startDate: d,
      dueTimes: slot ? [slot] : Array.isArray(cl.dueTimes) ? cl.dueTimes : [],
      assign: pid ? 'person' : 'anyone', assigneeId: pid, assigneeName: name,
    })
  }
  return dates.length
}
