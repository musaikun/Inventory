/** ルーティンの実施の表の、期間と担当者ごとの数え（UX-001）。担当は今の表の担当で数える（担当を変えた前の日も今の担当に入る） */
import { lastDays, monthDays, statusStats } from './checklistSchedule.js'
import { isRecord } from '../composables/configShape.js'

export const PERIODS = [{ k: '28', label: '4週間' }, { k: 'this', label: '今月' }, { k: 'last', label: '先月' }, { k: '90', label: '90日' }] as const
export type Period = typeof PERIODS[number]['k']
export function periodDays(k: string, today: string): string[] {
  if (k === '90' || k === '28') return lastDays(Number(k), today)
  const d = new Date(`${today}T00:00:00`)
  if (k === 'last') { d.setDate(1); d.setMonth(d.getMonth() - 1) }
  return monthDays(d.getFullYear(), d.getMonth()).days.filter(x => x <= today)
}

export type Stats = ReturnType<typeof statusStats>
const _sum = (list: readonly Stats[]): Stats => {
  const s = list.reduce((a, r) => ({ y: a.y + r.y, p: a.p + r.p, n: a.n + r.n, late: a.late + r.late }), { y: 0, p: 0, n: 0, late: 0 })
  const total = s.y + s.p + s.n
  return { ...s, total, rate: total ? Math.round(s.y / total * 100) : null }
}
export const sumStats = _sum
/** 担当の人ごと。担当を決めていない表は「誰でも」（id ''）。抜けの多い順 */
export function byPerson(rows: readonly { cl: unknown, stats: Stats }[], names: ReadonlyMap<string, string> = new Map()): { id: string, name: string, stats: Stats }[] {
  const m = new Map<string, { name: string, list: Stats[] }>()
  for (const { cl, stats } of rows) {
    const id = personOf(cl)
    const g = m.get(id) ?? { name: id ? names.get(id) || (isRecord(cl) && typeof cl.assigneeName === 'string' && cl.assigneeName) || '名前なし' : '誰でも', list: [] }
    g.list.push(stats); m.set(id, g)
  }
  return [...m].map(([id, g]) => ({ id, name: g.name, stats: _sum(g.list) })).filter(x => x.stats.total)
    .sort((a, b) => b.stats.n - a.stats.n || a.name.localeCompare(b.name))
}
export const personOf = (cl: unknown): string => (isRecord(cl) && cl.assign === 'person' && typeof cl.assigneeId === 'string' ? cl.assigneeId : '')
