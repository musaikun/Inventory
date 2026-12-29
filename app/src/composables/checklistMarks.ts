// 送っている途中の✓（1回の記録ごと）。続けて押したとき、先の1件の答え・失敗・読み直しで、ほかの✓を消さないため（UX-001）
import { isRecord } from './configShape.js'

type Run = Record<string, unknown>
type Marks = Record<string, unknown>
/** 1回押した分。marks は項目 → 付けた印（null は外した） */
interface Sending { key: string, marks: Marks, before: Marks }

const marksOf = (run: unknown): Marks => (isRecord(run) && isRecord(run.marks) ? { ...run.marks } : {})
const put = (marks: Marks, id: string, m: unknown) => { if (m) marks[id] = m; else delete marks[id] }

let _sending: Sending[] = []
/** 最後に受け取った、サーバーの記録の時刻 */
const _seen = new Map<string, string>()

export function forgetSending(): void { _sending = []; _seen.clear() }

export function startSending(key: string, marks: Marks, run: unknown): Sending {
  const now = marksOf(run)
  const s: Sending = { key, marks, before: Object.fromEntries(Object.keys(marks).map(id => [id, now[id] ?? null])) }
  _sending = [..._sending, s]
  return s
}

/** サーバーの記録に、まだ送っている途中の印を重ねる */
export function withSending(key: string, run: Run): Run {
  const mine = _sending.filter(s => s.key === key)
  if (!mine.length) return run
  const marks = marksOf(run)
  for (const s of mine) for (const id of Object.keys(s.marks)) put(marks, id, s.marks[id])
  return { ...run, marks }
}

/** 一覧の読み直しで届いた記録。このあとに届く古い答えで戻さないよう、時刻を覚える */
export function pulled(key: string, run: Run): Run {
  const at = typeof run.updatedAt === 'string' ? run.updatedAt : ''
  if (at > (_seen.get(key) ?? '')) _seen.set(key, at)
  return withSending(key, run)
}

/** 送れた。答えが順番どおりに来ないことがあるので、古い答えなら今の記録のまま */
export function sent(s: Sending, now: Run | undefined, got: Run | null): Run | undefined {
  if (!_sending.includes(s)) return now   // 途中でログアウトした
  _sending = _sending.filter(x => x !== s)
  if (!got) return now
  const at = typeof got.updatedAt === 'string' ? got.updatedAt : ''
  if (at < (_seen.get(s.key) ?? '')) return now
  _seen.set(s.key, at)
  return withSending(s.key, got)
}

/** 送れなかった。この1回で変えた印だけを元へ戻す。何も残らなければ undefined */
export function unsent(s: Sending, now: Run | undefined, hadRun: boolean): Run | undefined {
  if (!_sending.includes(s)) return now   // 途中でログアウトした
  _sending = _sending.filter(x => x !== s)
  if (!now) return undefined
  const marks = marksOf(now)
  for (const id of Object.keys(s.before)) if (!_sending.some(x => x.key === s.key && id in x.marks)) put(marks, id, s.before[id])
  return hadRun || Object.keys(marks).length ? { ...now, marks } : undefined
}
