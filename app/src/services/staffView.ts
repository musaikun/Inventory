// スタッフ画面の言葉と時間の書き方・使った日とやったことのまとめ方。画面を持たない決まりだけ。
import { groupsOf } from '../../../shared/permissions.js'

// 権限のまとまり（User決定 2026-10-15）
export const GROUPS = [
  { key: 'inventory', label: '在庫管理', note: '数える・入出庫・発注・棚卸の開始と完了・招待する・並び替え・金額を見る' },
  { key: 'tasks',     label: 'タスク管理', note: 'やることを作る（完了の印は誰でも）' },
  { key: 'taskEdit',  label: '他の人が登録した業務の編集', note: '名称・日時・担当などを直す（消すのは登録した人とオーナー）' },
  { key: 'data',      label: 'データの更新', note: '品目の取り込み・書き出し・品目の情報を直す・発注日と発注点' },
  { key: 'report',    label: 'レポート・分析・証跡', note: 'レポート・過去の履歴・ほかのスタッフの使用履歴' },
]
const GROUP_SHORT: Record<string, string> = { inventory: '在庫管理', tasks: 'タスク', taskEdit: '他の人の業務の編集', data: 'データ', report: 'レポート' }
export const ACT_ICON: Record<string, string> = { stock: 'box', order: 'receipt', in: 'inbox', out: 'upload', task: 'plus', done: 'check' }   // 線のアイコンの名前

export interface StaffLike { owner?: boolean; role?: string; groups?: string[]; grants?: unknown }

// 肩書き（アルバイト・社員）は出さない。管理者（スタッフの管理）だけ印を出す（User 2026-12-02）
export const roleLabel = (r: unknown) => (r === 'admin' ? '管理者' : '')
export function summary(s: StaffLike) {
  if (s.owner) return 'すべての権限'
  if (s.role === 'admin') return 'すべての権限・スタッフの管理'
  const g = s.groups ?? groupsOf(s.role ?? '', s.grants)
  return g.length ? g.map(k => GROUP_SHORT[k]).join('・') : '権限なし（やることの完了だけ）'
}
export const initial = (n: unknown) => String(n || '?').trim().slice(0, 1)
export const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}時間${m % 60 ? `${m % 60}分` : ''}` : `${m}分`)
export const hm = (iso: string) => { const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
export const md = (iso: string) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}` }
export function ago(iso: string | null | undefined, now: number) {
  if (!iso) return 'まだ使っていません'
  const m = Math.floor((now - new Date(iso).getTime()) / 60000)
  if (m < 60) return m < 1 ? '1分以内' : `${m}分前`
  const d = new Date(iso), t = new Date(now)
  if (d.toDateString() === t.toDateString()) return `今日 ${hm(iso)}`
  if (d.toDateString() === new Date(now - 86400_000).toDateString()) return `昨日 ${hm(iso)}`
  return `${md(iso)} ${hm(iso)}`
}

// 使った日（1日1行にまとめ、押すと開いた回ごと）・やったこと（日ごと）
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
export function dayHead(iso: string, now: number) {
  const d = new Date(iso), t = new Date(now)
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  const y = new Date(now - 86400_000)
  return `${same(d, t) ? '今日 ・ ' : same(d, y) ? '昨日 ・ ' : ''}${d.getMonth() + 1}月${d.getDate()}日（${WEEK[d.getDay()]}）`
}

export interface Action { at: string; kind?: string; text?: string; sub?: string }
export function groupActions(actions: readonly Action[], now: number) {
  const out: { head: string; items: Action[] }[] = []
  for (const a of actions) {
    const h = dayHead(a.at, now)
    const last = out[out.length - 1]
    if (!last || last.head !== h) out.push({ head: h, items: [a] })
    else last.items.push(a)
  }
  return out
}

export interface WorkRun { startedAt: string; lastSeenAt: string; minutes: number }
export interface WorkDay { key: string; head: string; first: string; last: string; minutes: number; runs: WorkRun[] }
export function groupWorkDays(work: readonly WorkRun[], now: number): WorkDay[] {
  const map = new Map<string, WorkDay>()
  for (const w of work) {
    const key = new Date(w.startedAt).toDateString()
    let d = map.get(key)
    if (!d) { d = { key, head: dayHead(w.startedAt, now), first: w.startedAt, last: w.lastSeenAt, minutes: 0, runs: [] }; map.set(key, d) }
    if (w.startedAt < d.first) d.first = w.startedAt
    if (w.lastSeenAt > d.last) d.last = w.lastSeenAt
    d.minutes += w.minutes
    d.runs.push(w)
  }
  return [...map.values()]
    .map(d => ({ ...d, runs: d.runs.sort((a, b) => a.startedAt.localeCompare(b.startedAt)) }))
    .sort((a, b) => b.first.localeCompare(a.first))
}
