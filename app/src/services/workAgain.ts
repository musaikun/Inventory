// 「完了タスクをもう一度」（UX-001）: 済んだ業務の中身を、新しい登録の初めの中身にする。日付・期間・添付は写さない
import { doneItems } from './doneHistory.js'
import { localDateKey } from '../utils/localDate.js'
import type { Task } from '../composables/useTasks.js'

/** 選べる業務（新しく済ませた順）。同じ名前は、いちばん新しい1件だけ */
export function againItems(list: readonly Task[]): Task[] {
  const seen = new Set<string>()
  return doneItems(list).filter(t => {
    if (seen.has(t.text)) return false
    seen.add(t.text)
    return true
  })
}
/** 「12/28に完了 ・ 15:00 ・ 佐藤」 */
export function againWords(t: Task): string {
  const d = localDateKey(new Date(String(t.doneAt)))
  return [`${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}に完了`, t.dueTime?.replace(/^0/, ''), t.assign === 'person' ? t.assigneeName : ''].filter(Boolean).join(' ・ ')
}
/** 登録の画面へ渡す形（お気に入りと同じ）。mine: 自分が作った業務（完了の通知は、作った人の希望なので自分の分だけ写す） */
export function againTemplate(t: Task, mine: boolean) {
  return { kind: 'task', name: t.text, data: {
    note: t.note ?? '', dueTime: t.dueTime ?? '', endTime: t.endTime ?? '', timeMode: t.timeMode ?? (t.dueTime ? '' : 'by'),
    items: (t.steps ?? []).map(s => ({ text: s.text })), assign: { mode: t.assign ?? 'anyone', id: t.assigneeId ?? '' },
    adminsOnly: t.visibility === 'admins', notifyDone: mine && !!t.notifyDone,
  } }
}
