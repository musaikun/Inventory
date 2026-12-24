/**
 * やることの権限（User決定 2026-10-14）。完了したら「記録」として固める。
 * 端末（app）とサーバー（worker）が同じこのファイルを読む。
 *
 * - 完了の印: 担当が特定の人ならその人（管理者は代わりに付けられる）。「誰でも」「未定」は誰でも
 * - 取り消し: 付けた本人がその日のうちだけ。それ以降は管理者だけ（差し戻し）
 * - 付け直し: その日のうちに取り消した本人が付け直したら、元の完了時刻に戻す
 * - 文面・日付・時刻・担当・メモを直す: 未完了の間だけ、作った人（やることを作る権限があるとき）・オーナー・
 *   管理者・「他の人が登録した業務の編集」を許された人（モックに合わせた・User 2026-12-24。メモはだれでも下に足せる＝経過）
 * - 消す: 作った人とオーナーだけ。完了したものは誰も消せない
 * - アプリが自動で作ったやること（kind あり・参加申請など）は、人の手では完了・取り消し・直す・消すができない
 * - アプリが登録する「はじめにやること」（作った人 pantops・id auto_）は直す・消すができない。済みにはできる（User 2026-12-06）
 * 管理者 = オーナーと管理者（役割 admin）
 *
 * dayOf(iso) は「その日」の日付キー（端末はその端末の日付、サーバーは日本時間）
 */

/** 確かめる人 */
export interface Me {
  id: string
  admin: boolean
  canCreate: boolean
  owner?: boolean
  editOthers?: boolean   // 他の人が登録した業務の編集（管理者と、許された人）
}

/** やることのうち、権限の判定で見るところ（端末の記録とサーバーの1件の両方） */
export interface TaskLike {
  id?: string | number | null
  kind?: string | null
  deletedAt?: string | null
  doneAt?: string | null
  doneById?: string | null
  doneList?: readonly { id: string, at: string }[] | null
  assign?: string | null
  assigneeId?: string | null
  createdBy?: string | null
  createdById?: string | null
  prevDoneAt?: string | null
  prevDoneById?: string | null
}

type MaybeTask = TaskLike | null | undefined
/** 「その日」の日付キーを作る */
export type DayOf = (iso: string) => string

const _done = (t: MaybeTask): t is TaskLike & { doneAt: string } => !!t?.doneAt

/** 完了の印を付けられるか（「全員」は各自の印なので別） */
export function canComplete(t: MaybeTask, me: Me): boolean {
  if (!t || t.deletedAt || t.kind || _done(t)) return false
  if (t.assign === 'person') return t.assigneeId === me.id || me.admin
  return true
}

/** 完了を取り消せるか。本人はその日のうち、管理者はいつでも */
export function canUndo(t: MaybeTask, me: Me, today: string, dayOf: DayOf): boolean {
  if (!t || t.deletedAt || t.kind || !_done(t)) return false
  if (me.admin) return true
  return !!t.doneById && t.doneById === me.id && dayOf(t.doneAt) === today
}

/** 「全員」のやることで自分の印を外せるか（本人がその日のうち。管理者はいつでも） */
export function canUnmark(t: MaybeTask, me: Me, today: string, dayOf: DayOf): boolean {
  const mine = (t?.doneList ?? []).find(x => x.id === me.id)
  if (!mine) return false
  return me.admin || dayOf(mine.at) === today
}

/** アプリが登録したはじめにやること（品目を用意する・導線を決める など） */
export function isAutoTask(t: MaybeTask): boolean { return t?.createdBy === 'pantops' || String(t?.id || '').startsWith('auto_') }

/** 文面・日付・時刻・担当・メモを直せるか（作った人・オーナー・他の人の業務を直せる人） */
export function canEdit(t: MaybeTask, me: Me): boolean {
  if (!t || t.deletedAt || t.kind || _done(t) || isAutoTask(t)) return false
  return !!me.owner || !!me.editOthers || (t.createdById === me.id && me.canCreate)
}

/** 消せるか（作った人とオーナー。完了したものは誰も消せない） */
export function canRemove(t: MaybeTask, me: Me): boolean {
  return canEdit(t, { ...me, editOthers: false })
}

/**
 * 付け直しのときの完了時刻。その日のうちに取り消した本人なら元の時刻、ほかは now。
 * 取り消しのときに prevDoneAt / prevDoneById を残しておく（管理者の差し戻しは残さない）
 */
export function redoDoneAt(t: MaybeTask, me: Me, now: string, today: string, dayOf: DayOf): string {
  if (t?.prevDoneAt && t.prevDoneById === me.id && dayOf(t.prevDoneAt) === today) return t.prevDoneAt
  return now
}

/** 取り消しのときに残す元の完了（本人の取り消しだけ。管理者が他人の完了を差し戻したら残さない） */
export function undoKeep(t: MaybeTask, me: Me): { prevDoneAt: string | null | undefined, prevDoneById: string | null } {
  if (t?.doneById && t.doneById === me.id) return { prevDoneAt: t.doneAt, prevDoneById: t.doneById }
  return { prevDoneAt: null, prevDoneById: null }
}
