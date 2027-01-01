// 日誌のその日の中身を、タイムラインの行に組み立てる（User決定 2026-10-26・モック キャンバス「日誌カレンダー」①）。
// 何をやったか・これから何をするか。時刻のないもの（期限切れ・時刻なしのやること・進行中・メモ）は「終日」に
// state: done（済み）| todo（まだ）| missed（過ぎた日のやり残し）| live（途中）| plan（先の日の予定）
// 棚卸（始め・終わりのある記録）は区間に（User決定 2026-10-26・キャンバス⑤）: 開始・中断・再開・終了の小さな行（ev）と、
// 縦の線の横の帯（band: start | solid | hatch（中断）| end）。かぶった業務には during（棚卸の最中／棚卸の中断中）
// 人ごとの入力（ev: join）も区間の行に入れる。だれが何時から何時まで何品目を入れたか（User決定 2026-11-02）
// 画面には依存しない（材料は引数で受け取る）
import { stockTimeLabel, fmtHm, fmtDuration } from './journalRecords.js'
import { isSimple, type DayChecklist, type SlotRun } from './checklistSchedule.js'
import { localDateKey } from '../utils/localDate.js'
import { isRecord } from '../composables/configShape'

/** やること・イベント（useTasks の1件。使う項目だけ） */
export interface TlTask {
  id: string, text: string, date?: string | null, dueTime?: string | null, endTime?: string | null, deadline?: string | null,
  doneAt?: string | null, doneBy?: string | null, assign?: string | null, assigneeName?: string | null, note?: string | null,
  progress?: string | null, waitNote?: string | null, lastNote?: { body?: unknown } | null,
}
/** 棚卸・発注・入出庫の記録（journalRecords が組んだもの。使う項目だけ） */
export interface TlRecord {
  key: string, kind: string, title?: string, by?: string, at?: number | null, end?: number | null, imported?: boolean,
  pauses?: { from: number, to: number }[], crew?: { name: string, from: number, to: number, count: number }[], lines?: readonly { item?: unknown, supplier?: unknown }[], session?: unknown,
}
/** 今日だけ: 途中の棚卸・発注 */
export interface TlLive { kind: 'stock' | 'order', session?: { startedAt?: unknown } | null, count: number }   // session は棚卸・発注の記録のまま（押すと親へそのまま返す）
export type TlRef =
  | { type: 'task' | 'progress', task: TlTask } | { type: 'list', run: SlotRun } | { type: 'record', rec: TlRecord }
  | { type: 'live', session: TlLive['session'] } | { type: 'note' }
/** タイムラインの1行 */
export interface TlRow {
  key: string, time: string, kind: string, title: string | undefined, sub: string, state: string, ref: TlRef, note?: string,
  ev?: 'start' | 'pause' | 'resume' | 'join' | 'end', span?: string, band?: string, during?: string,
  pauseCount?: number, pauseMs?: number, crewCount?: number, multi?: boolean, event?: boolean, someday?: boolean, info?: boolean,
}

const _hm = (iso: string): string => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : fmtHm(d.getTime()) }
// 並べるための時刻（'09:05'。fmtHm は '9:05' なので文字の順にならない）
const _hhmm = (v: string | number): string => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const _key = (ms: number): string => localDateKey(new Date(ms))
const _md = (k: unknown): string => { const [, m, d] = String(k).split('-').map(Number); return m ? `${m}/${d}` : '' }

interface Day { date: string, today: string, past: boolean, future: boolean }
type Span = { key: string, from: number, to: number, pauses: { from: number, to: number }[] }

const _who = (t: TlTask): string => (t.assign === 'person' ? t.assigneeName || '' : '')
const _sub = (...parts: unknown[]): string => parts.filter(Boolean).join(' ・ ')
const _dayState = (d: Day, done: unknown): string => (done ? 'done' : d.past ? 'missed' : d.future ? 'plan' : 'todo')
/** 期間「1/1〜1/5」。始まりが無い・同じ日なら「期限 1/5」 */
const _until = (t: TlTask): string => (!t.deadline ? '' : t.date && t.deadline > t.date ? `${_md(t.date)}〜${_md(t.deadline)}` : `期限 ${_md(t.deadline)}`)
const _waiting = (t: TlTask): string => (t.progress === 'waiting' ? `待ち${t.waitNote ? `・${t.waitNote}` : ''}` : '')

/** やること: 前の日から残っている・持ち越し・進行中・その日のもの */
function _taskRows(d: Day, { late, carry, progress, tasks }: { late: readonly TlTask[], carry: readonly TlTask[], progress: readonly TlTask[], tasks: readonly TlTask[] }): TlRow[] {
  // 札は短く: 今日のものは「本日」、ほかの日のものは「予定」（User決定 2026-11-11）。期限切れ・持ち越しは今日だけに出るので「本日」
  const _tk = (t: TlTask): string => (t.date === d.today ? '本日' : '予定')
  const ref = (t: TlTask): TlRef => ({ type: 'task', task: t })
  return [
    ...late.map(t => ({ key: t.id, time: '', kind: '本日', title: t.text, sub: [`${_md(t.date)}から`, _who(t)].filter(Boolean).join(' ・ '), state: 'missed', note: t.note || '', ref: ref(t) })),
    ...carry.map(t => ({ key: t.id, time: '', kind: '本日', title: t.text, sub: [_until(t), _who(t)].filter(Boolean).join(' ・ '), state: 'todo', note: t.note || '', ref: ref(t) })),
    ...progress.map(t => ({ key: t.id, time: '', kind: '進行中', title: t.text, sub: _sub(_waiting(t), t.lastNote?.body || '', _who(t)), state: 'live', ref: { type: 'progress', task: t } satisfies TlRef })),
    ...tasks.map(t => {
      const sub = t.doneAt ? [t.doneBy, _hm(t.doneAt)].filter(Boolean).join(' ') : _sub(_until(t), _who(t))
      return { key: t.id, time: t.dueTime || '', kind: _tk(t), title: t.text, sub, state: !t.doneAt && d.past && (t.deadline ?? '') >= d.today ? 'todo' : _dayState(d, t.doneAt), note: t.note || '', ref: ref(t) }
    }),
  ]
}

/** 定期（1日に何回もあるものは回ごと） */
function _listRows(d: Day, lists: readonly DayChecklist[]): TlRow[] {
  return lists.flatMap(r => r.slots.map((s, i) => {
    const by = Object.values(s.marks).map(m => (isRecord(m) && typeof m.by === 'string' ? m.by : '')).filter(Boolean)[0] || ''
    const count = isSimple(r.cl) ? '' : `${s.filled}/${s.total}`
    const sub = s.complete ? _sub(by && `${by} ${s.lastAt ? _hm(s.lastAt) : ''}`.trim(), count) : count
    const title = r.slots.length > 1 ? `${r.cl.name}（${i + 1}回目）` : r.cl.name
    return { key: `cl-${r.cl.id}-${s.slot}`, time: s.slot || '', kind: '繰り返し', title, sub, state: _dayState(d, s.complete), ref: { type: 'list', run: s } satisfies TlRef }
  }))
}

/** 中断・再開の行。日をまたいだら「翌日に続く」「前日から」 */
function _pauseRows(r: TlRecord, pauses: readonly { from: number, to: number }[], inDay: (t: number) => boolean, ref: TlRef): TlRow[] {
  const at = r.at ?? 0
  return pauses.flatMap((p, i) => [
    ...(inDay(p.from) ? [{ key: `${r.key}-p${i}`, time: _hhmm(p.from), ev: 'pause' as const, span: r.key, kind: '棚卸', title: inDay(p.to) ? `中断 ${fmtDuration(p.to - p.from)}` : '中断（翌日に続く）', sub: inDay(p.to) ? `${fmtHm(p.from)}〜${fmtHm(p.to)}` : `${fmtHm(p.from)}〜 ${_md(_key(p.to))} ${fmtHm(p.to)}`, state: 'done', ref }] : []),
    ...(inDay(p.to) ? [{ key: `${r.key}-r${i}`, time: _hhmm(p.to), ev: 'resume' as const, span: r.key, kind: '棚卸', title: inDay(p.from) ? '再開' : '再開（前日から）', sub: inDay(p.from) ? '' : `${_md(_key(at))} ${fmtHm(at)} 開始`, state: 'done', ref }] : []),
  ])
}

/**
 * 棚卸の区間: 開始・中断・再開・人ごとの入力・終了の行と、帯の範囲（spans に足す）。
 * 日をまたいだ棚卸は、この日の分だけ出す（始めた日: 開始〜翌日へ続く中断 ／ 終えた日: 前日からの再開〜完了・User決定 2026-11-05）
 */
function _stockSpanRows(d: Day, r: TlRecord, at: number, end: number, spans: Span[]): TlRow[] {
  const ref: TlRef = { type: 'record', rec: r }
  const d0 = new Date(d.date + 'T00:00:00').getTime(), d1 = d0 + 86400_000
  const inDay = (t: number): boolean => t >= d0 && t < d1
  const pauses = (r.pauses ?? []).map(p => ({ from: p.from, to: p.to }))
  spans.push({ key: r.key, from: Math.max(at, d0), to: Math.min(end, d1 - 1), pauses: pauses.map(p => ({ from: Math.max(p.from, d0), to: Math.min(p.to, d1 - 1) })) })
  const out: TlRow[] = []
  if (inDay(at)) out.push({ key: `${r.key}-s`, time: _hhmm(at), ev: 'start', span: r.key, kind: '棚卸', title: '棚卸 開始', sub: r.by || '', state: 'done', ref })
  out.push(..._pauseRows(r, pauses, inDay, ref))
  const crew = (r.crew ?? []).filter(c => inDay(c.from))
  crew.forEach((c, i) => {
    out.push({ key: `${r.key}-j${i}`, time: _hhmm(c.from), ev: 'join', span: r.key, kind: '棚卸', title: `${c.name} ${c.count}品目`, sub: `${fmtHm(c.from)}〜${fmtHm(c.to)}`, state: 'done', ref })
  })
  if (inDay(end)) {
    const dayPauses = pauses.filter(p => inDay(p.from) && inDay(p.to))
    out.push({ key: `${r.key}-e`, time: _hhmm(end), ev: 'end', span: r.key, kind: '棚卸', title: r.title, sub: stockTimeLabel(r), state: 'done', ref, pauseCount: dayPauses.length, pauseMs: dayPauses.reduce((n, p) => n + (p.to - p.from), 0), crewCount: crew.length, multi: !inDay(at) || !inDay(end) })
  }
  return out
}

const REC: Record<string, string> = { stock: '棚卸', order: '発注', in: '入庫', out: '出庫' }
/** 棚卸・発注・入出庫の記録（始め・終わりのある棚卸は区間に） */
function _recordRows(d: Day, records: readonly TlRecord[], spans: Span[]): TlRow[] {
  return records.flatMap(r => {
    const at = r.at, end = r.end
    if (r.kind === 'stock' && !r.imported && at != null && end != null && end > at) return _stockSpanRows(d, r, at, end, spans)
    const sub = r.kind === 'stock' ? _sub(stockTimeLabel(r), r.by) : _sub(r.by, r.lines?.slice(0, 3).map(l => l.item).join('・'))
    return [{ key: r.key, time: at != null ? _hhmm(at) : '', kind: REC[r.kind] || '記録', title: r.title, sub, state: 'done', ref: { type: 'record', rec: r } satisfies TlRef }]
  })
}

/** 途中の棚卸・発注 */
function _liveRows(live: readonly TlLive[]): TlRow[] {
  return live.map(l => {
    const st = l.session?.startedAt
    const word = l.kind === 'order' ? '発注' : '棚卸'
    return { key: `live-${l.kind}`, time: st && (typeof st === 'string' || typeof st === 'number') ? _hhmm(st) : '', kind: word, title: `${word} 中断中`, sub: `${l.count}品目`, state: 'live', ref: { type: 'live', session: l.session } satisfies TlRef }
  })
}

const _noZero = (hm: string): string => hm.replace(/^0/, '')
/** イベント。何日も続くイベントの時刻は始まりの日だけ（ほかの日は終日） */
function _eventRows(d: Day, events: readonly TlTask[]): TlRow[] {
  return events.map(t => {
    const range = t.deadline && t.date && t.deadline > t.date ? `${_md(t.date)}〜${_md(t.deadline)}` : ''
    const time = t.dueTime ? `${_noZero(t.dueTime)}${t.endTime ? `〜${_noZero(t.endTime)}` : ''}` : ''
    return { key: t.id, time: t.dueTime && t.date === d.date ? t.dueTime : '', kind: 'イベント', title: t.text, sub: _sub(range, time), state: 'info', event: true, note: t.note || '', ref: { type: 'task', task: t } satisfies TlRef }
  })
}

const EV: Record<string, number> = { start: 0, join: 0.5, pause: 1, resume: 2, end: 4 }
const _evOrder = (x: TlRow): number => EV[x.ev ?? ''] ?? 3
const _byTime = (a: TlRow, b: TlRow): number => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0) || _evOrder(a) - _evOrder(b)

/** 帯とかぶり: その日の分（時刻）で比べる */
function _markBands(timed: TlRow[], spans: readonly Span[]): void {
  const _min = (hm: string): number => { const [h = 0, m = 0] = hm.split(':').map(Number); return h * 60 + m }
  const _mm = (ms: number): number => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes() }
  for (const x of timed) {
    const t = _min(x.time)
    const sp = spans.find(z => (x.span ? z.key === x.span : t >= _mm(z.from) && t <= _mm(z.to)))
    if (!sp) continue
    const paused = sp.pauses.some(p => t >= _mm(p.from) && t < _mm(p.to))
    x.band = x.ev === 'start' ? 'start' : x.ev === 'end' ? 'end' : x.ev === 'pause' || (paused && x.ev !== 'resume') ? 'hatch' : 'solid'
    if (!x.ev && t >= _mm(sp.from) && t <= _mm(sp.to)) x.during = paused ? '棚卸の中断中' : '棚卸の最中'
  }
}

/** 数に入れる行（予定・情報・記録・途中・区間の行・進行中・日付なしは入れない） */
const _counted = (x: TlRow): boolean => x.state !== 'plan' && x.state !== 'info' && !x.ev && !x.someday && !x.info
  && !['record', 'live', 'progress'].includes(x.ref.type)

/**
 * p.tasks: その日のやること（進行中は除く）／ p.late: 今日だけ・前の日から残っているやること／ p.carry: 今日だけ・期限がまだ先の、前の日からのやること／
 * p.progress: 済んでいない進行中（今日は全部、ほかの日はその日に帯がかかっているもの）／ p.lists: その日のルーティン（dayChecklist）／
 * p.records: 棚卸・発注・入出庫（journalRecords）／ p.live: 今日だけ・途中の棚卸・発注／ p.note: その日のメモ／
 * p.someday: 今日だけ・いつか（日付なし。数には入れない）／ p.events: その日のイベント（やることではない出来事。細い線で出し、数には入れない・User決定 2026-11-11）
 */
export function buildDayTimeline({ date, today, tasks = [], late = [], carry = [], progress = [], lists = [], records = [], live = [], note = '', someday = [], events = [] }: {
  date: string, today: string, tasks?: readonly TlTask[], late?: readonly TlTask[], carry?: readonly TlTask[], progress?: readonly TlTask[],
  lists?: readonly DayChecklist[], records?: readonly TlRecord[], live?: readonly TlLive[], note?: string, someday?: readonly TlTask[], events?: readonly TlTask[],
}) {
  const d: Day = { date, today, past: date < today, future: date > today }
  const spans: Span[] = []
  const out: TlRow[] = [
    ..._taskRows(d, { late, carry, progress, tasks }),
    ..._listRows(d, lists),
    ..._recordRows(d, records, spans),
    ..._liveRows(live),
    ..._eventRows(d, events),
    ...someday.map(t => ({ key: t.id, time: '', kind: '日付なし', title: t.text, sub: _who(t), state: 'todo', someday: true, ref: { type: 'task', task: t } satisfies TlRef })),
    ...(note ? [{ key: 'note', time: '', kind: 'メモ', title: note, sub: '', state: 'info', ref: { type: 'note' } satisfies TlRef }] : []),
  ]
  const allDay = out.filter(x => !x.time)
  const timed = out.filter(x => x.time).sort(_byTime)
  _markBands(timed, spans)
  const counted = out.filter(_counted)
  return { allDay, timed, done: counted.filter(x => x.state === 'done').length, count: counted.length }
}
