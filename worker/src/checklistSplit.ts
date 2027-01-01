// 定期を「この日から」「1日だけ」直す（checklistFrom.ts・checklistOnce.ts）に共通の確かめと記録
import { checklistView, type ChecklistView } from './checklistHandler.js'
import { checklistChange, logStatements } from './changeLog.js'
import { getField } from './unknownField.js'
import type { ChecklistRow } from './d1Rows.js'

export const SPLIT_ID = /^[\w-]{1,64}$/
export const splitStr = (v: unknown, n: number): string => (typeof v === 'string' ? v.trim().slice(0, n) : '')
type Fail = { _status: number, code?: string, error: string }
type Stale = { ok: true, stale: true, conflict: true, checklist: ChecklistView }
type Who = { id?: string, name?: string | null }

/** 元の定期を読み、直してよいかを見る。断る・古い版なら応答、通せば元の行 */
export async function loadRoutine(
  db: D1Database, { code, id }: { code: string, id: string }, body: unknown, { who, admin }: { who: Who, admin: boolean },
): Promise<{ prev: ChecklistRow } | Fail | Stale> {
  const prev = await db.prepare('SELECT * FROM checklists WHERE id = ? AND shop_code = ?').bind(id, code).first<ChecklistRow>()
  if (!prev || prev.deleted_at || prev.repeat_mode === 'none') return { _status: 404, error: '繰り返しが見つかりません' }
  if (!admin && prev.created_by_id !== who.id) return { _status: 403, code: 'checklist_forbidden', error: 'この繰り返しを直すのは、作った人と管理者だけです' }
  if (getField(body, 'baseUpdatedAt') !== prev.updated_at) return { ok: true, stale: true, conflict: true, checklist: checklistView(prev) }
  return { prev }
}

/** 担当（誰でも・特定の人）。特定の人なのに人が無ければ断る */
export function splitAssign(body: unknown): Pick<ChecklistRow, 'assign_mode' | 'assignee_id' | 'assignee_name'> | Fail {
  const person = getField(body, 'assign') === 'person'
  const assigneeId = person ? splitStr(getField(body, 'assigneeId'), 64) : ''
  if (person && !assigneeId) return { _status: 400, code: 'invalid_checklist', error: '担当の人を選んでください' }
  return { assign_mode: person ? 'person' : 'anyone', assignee_id: assigneeId || null, assignee_name: person ? (splitStr(getField(body, 'assigneeName'), 40) || null) : null }
}

/** 元の定期の変更と新しいチェック表の作成を記録する文（書けたときだけ残る） */
export function splitLogs(
  db: D1Database, code: string, who: Who,
  { prev, next, row }: { prev: ChecklistRow, next: ChecklistRow, row: ChecklistRow },
  guard: { sql: string, binds: readonly unknown[] },
): D1PreparedStatement[] {
  const edit = checklistChange(prev, next), made = checklistChange(null, row)
  return logStatements(db, code, who, [
    ...(edit ? [{ target: 'checklist', targetId: prev.id, ...edit }] : []), ...(made ? [{ target: 'checklist', targetId: row.id, ...made }] : []),
  ], { guard })
}
