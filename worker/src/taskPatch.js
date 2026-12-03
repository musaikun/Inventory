// やることの「変えたところだけ」を今の1件に重ねる（SYNC-1・User決定 2026-12-03）。
//
// 以前は端末が1件を丸ごと送り、端末の時計（updatedAt）の新しい方で置き換えていた。そのため
// - 別の人が別のところ（日付と文面）を同時に直すと、先の変更が黙って消えた
// - 古い画面のまま文面を直すと、その間に付いた「済み」が取り消された（管理者のとき）
// - 時計の進んだ端末がいつも勝った
// 新しい端末は `changed`（変えた項目の名前）と `base`（変える前に見ていた値）を付けて送る。
// サーバーは今の行を正とし、changed の項目だけを送られた値にする。順番はサーバーの時刻で決める。
// changed の無い古い端末の送信は、これまでどおり丸ごと（index.js がこのモジュールを通さない）。

/** 端末が変えられる項目。いっしょに動く項目は1つにまとめて扱う（担当の人・済みにした人） */
const GROUPS = {
  text: ['text'], date: ['date'], dueTime: ['dueTime'], endTime: ['endTime'], category: ['category'],
  visibility: ['visibility'], progress: ['progress'], waitNote: ['waitNote'], deadline: ['deadline'],
  steps: ['steps'], note: ['note'],
  assign: ['assign', 'assigneeId', 'assigneeName'], assigneeId: ['assign', 'assigneeId', 'assigneeName'],
  assigneeName: ['assign', 'assigneeId', 'assigneeName'],
  doneAt: ['doneAt', 'doneBy', 'doneById'], deletedAt: ['deletedAt'],
}
/** 競合（同じところを別の人が先に直していた）を見る項目。担当・済みは誰がしたかが別に残るので見ない */
const WATCH = ['text', 'date', 'dueTime', 'endTime', 'category', 'visibility', 'waitNote', 'deadline', 'steps', 'note']

const _steps = v => {
  let a = v
  if (typeof v === 'string') { try { a = JSON.parse(v) } catch (_) { a = [] } }
  return Array.isArray(a) ? a : []
}

/** tasks の行を、端末が送る1件の形にする */
export function taskRowToBody(row) {
  return {
    id: row.id, date: row.task_date ?? '', text: row.body ?? '',
    createdBy: row.created_by ?? '', createdById: row.created_by_id ?? '', createdAt: row.created_at ?? null,
    doneAt: row.done_at ?? null, doneBy: row.done_by ?? null, doneById: row.done_by_id ?? null,
    deletedAt: row.deleted_at ?? null,
    assign: row.assign_mode ?? 'anyone', assigneeId: row.assignee_id ?? null, assigneeName: row.assignee_name ?? null,
    dueTime: row.due_time ?? null, endTime: row.end_time ?? null, category: row.category ?? null,
    visibility: row.visibility ?? null, progress: row.progress ?? null, waitNote: row.wait_note ?? null,
    deadline: row.deadline ?? null, steps: _steps(row.steps_json), note: row.note ?? null,
  }
}

const _norm = (k, v) => {
  if (k === 'steps') return JSON.stringify(_steps(v).map(s => [String(s?.id ?? ''), String(s?.text ?? '').trim(), !!s?.done]))
  if (v === undefined || v === null || v === '') return null
  return typeof v === 'string' ? v.trim() : JSON.stringify(v)
}

/** 順番はサーバーの時刻。前の行が（時計の進んだ端末で）未来の時刻を持っていても、その後ろにする */
export function serverUpdatedAt(prevUpdatedAt, nowIso = new Date().toISOString()) {
  const now = Date.parse(nowIso), prev = Date.parse(prevUpdatedAt || '')
  return new Date(Number.isFinite(prev) && prev >= now ? prev + 1 : now).toISOString()
}

/**
 * @param {object} row  今の行（tasks。taskRowToBody に要る列を含む）
 * @param {object} body 端末の送信（changed・base 付き）
 * @returns {{ body: object, conflicts: string[] }} 重ねた1件と、同じところを先に直されていた項目
 */
export function mergeTaskPatch(row, body, nowIso = new Date().toISOString()) {
  const cur = taskRowToBody(row)
  const keys = new Set()
  for (const k of Array.isArray(body?.changed) ? body.changed : []) for (const g of GROUPS[k] ?? []) keys.add(g)
  const merged = { ...cur }
  for (const k of keys) merged[k] = body[k] ?? null
  if (body?.restore === true) { merged.restore = true; merged.deletedAt = null }
  if (typeof body?.pushEndpoint === 'string') merged.pushEndpoint = body.pushEndpoint
  merged.updatedAt = serverUpdatedAt(row.updated_at, nowIso)
  const base = body?.base && typeof body.base === 'object' ? body.base : null
  const conflicts = base
    ? WATCH.filter(k => keys.has(k) && k in base && _norm(k, base[k]) !== _norm(k, cur[k]) && _norm(k, body[k]) !== _norm(k, cur[k]))
    : []
  return { body: merged, conflicts }
}
