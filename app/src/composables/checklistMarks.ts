// ルーティンの✓の、送っている途中・未送信の分（UX-001）。
// 続けて押したとき、先の1件の答え・失敗・一覧の読み直しで、ほかの✓を消さない。
// 圏外で付けた分は未送信の列（storeQueue の 'mark'）に残り、開き直しても画面に重ねる
import { isRecord } from './configShape.js'
import { activeEntries } from './storeQueue.js'
import { runKey, WHOLE } from '../services/checklistSchedule.js'

type Run = Record<string, unknown>
type Marks = Record<string, unknown>
/** その回の全部（サーバーと同じ） */
export const EVERY = '*'

/** 1回押した分。未送信の列にもこの形で残る。at は押した時刻、label は未送信の一覧に出す名前 */
export interface MarkReq {
  id: string, date: string, slot: string, itemId: string, state: string | null
  reason: string, by: string, byId: string, at: string, label: string
}
interface Sending { key: string, req: MarkReq, before: Marks }

const _s = (v: unknown): string => (typeof v === 'string' ? v : '')
export function readMark(v: unknown): MarkReq | null {
  if (!isRecord(v) || !_s(v.id) || !_s(v.date) || !_s(v.itemId)) return null
  return { id: _s(v.id), date: _s(v.date), slot: _s(v.slot), itemId: _s(v.itemId), state: _s(v.state) || null, reason: _s(v.reason), by: _s(v.by), byId: _s(v.byId), at: _s(v.at), label: _s(v.label) }
}
export const markKey = (q: MarkReq): string => runKey(q.id, q.date, q.slot)

const marksOf = (run: unknown): Marks => (isRecord(run) && isRecord(run.marks) ? { ...run.marks } : {})
const put = (marks: Marks, id: string, m: unknown) => { if (m) marks[id] = m; else delete marks[id] }

/** 回の記録に1回分を重ねる。EVERY はまだの項目だけ見送る・見送った印だけ外す */
function apply(run: Run, q: MarkReq): Run {
  const marks = marksOf(run)
  const items: unknown[] = Array.isArray(run.items) && run.items.length ? run.items : [{ id: WHOLE }]
  const skipped = (k: string) => { const m = marks[k]; return isRecord(m) && m.s === 'skip' }
  const ids = q.itemId !== EVERY ? [q.itemId] : items.filter(isRecord).map(x => String(x.id)).filter(k => (q.state ? !marks[k] : skipped(k)))
  for (const k of ids) put(marks, k, q.state ? { s: q.state, by: q.by, byId: q.byId, at: q.at, ...(q.reason ? { reason: q.reason } : {}) } : null)
  return { ...run, marks }
}

let _sending: Sending[] = []
/** 最後に受け取った、サーバーの記録の時刻 */
const _seen = new Map<string, string>()

export function forgetSending(): void { _sending = []; _seen.clear() }

/** 未送信 → 送っている途中 の順に重ねる */
function withWaiting(key: string, run: Run): Run {
  const queued = activeEntries().filter(e => e.kind === 'mark').sort((a, b) => a.rev - b.rev).map(e => readMark(e.payload)).filter(q => q !== null)
  return [...queued, ..._sending.map(s => s.req)].filter(q => markKey(q) === key).reduce(apply, run)
}

export function startSending(req: MarkReq, run: Run): { sending: Sending, run: Run } {
  const next = apply(run, req), was = marksOf(run), now = marksOf(next)
  const ids = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter(id => was[id] !== now[id])
  const sending: Sending = { key: markKey(req), req, before: Object.fromEntries(ids.map(id => [id, was[id] ?? null])) }
  _sending = [..._sending, sending]
  return { sending, run: next }
}

/** サーバーから届いた記録（一覧の読み直し・送り直しの答え）。先に受けた記録より古ければ、今の記録のまま */
export function pulled(key: string, got: Run, now: Run | undefined): Run {
  const at = _s(got.updatedAt), seen = _seen.get(key) ?? ''
  if (at < seen && now) return now
  if (at > seen) _seen.set(key, at)
  return withWaiting(key, got)
}

/** 答えを受けた。got が null なら未送信の列に入った（画面はそのまま） */
export function sent(s: Sending, now: Run | undefined, got: Run | null): Run | undefined {
  if (!_sending.includes(s)) return now   // 途中でログアウトした
  _sending = _sending.filter(x => x !== s)
  return got ? pulled(s.key, got, now) : now
}

/** 断られた。この1回で変えた印だけを元へ戻す。何も残らなければ undefined */
export function unsent(s: Sending, now: Run | undefined, hadRun: boolean): Run | undefined {
  if (!_sending.includes(s)) return now   // 途中でログアウトした
  _sending = _sending.filter(x => x !== s)
  if (!now) return undefined
  const marks = marksOf(now)
  for (const id of Object.keys(s.before)) if (!_sending.some(x => x.key === s.key && id in x.before)) put(marks, id, s.before[id])
  return hadRun || Object.keys(marks).length ? { ...now, marks } : undefined
}

/** 未送信のまま残していた1回が、後で断られた。付けた印を外す（外した印は、一覧の読み直しで戻る） */
export function refused(q: MarkReq, now: Run | undefined): Run | undefined {
  const marks = marksOf(now)
  for (const [id, m] of Object.entries(marks)) if (isRecord(m) && m.at === q.at && m.byId === q.byId) delete marks[id]
  return now && Object.keys(marks).length ? { ...now, marks } : undefined
}
