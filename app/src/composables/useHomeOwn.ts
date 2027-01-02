// ホームに出す自分のみ（非公開）・全員完了（UX-001）。1回だけのものは「今日」、繰り返すものは「繰り返し」へ（User 2027-01-01）
import { computed, type Ref } from 'vue'
import { stepsOn, type PersonalItem } from './usePersonalTasks.js'
import { clock, ticked } from '../services/ownDetails.js'
import { stepsBar } from '../services/homeBars.js'
import type { GroupItem } from './useGroupTasks.js'
import type { TodayRow } from '../services/homeToday.js'

interface Mine {
  ready: boolean, items: readonly PersonalItem[], today: string
  scheduled: (t: PersonalItem) => boolean, done: (t: PersonalItem) => boolean, describe: (t: PersonalItem) => string
  toggle: (t: PersonalItem) => Promise<boolean>, open: (t: PersonalItem) => void
}
interface Team { ready: boolean, items: readonly GroupItem[], toggle: (t: GroupItem) => Promise<boolean>, show: (t: GroupItem) => void }
type OwnRow = TodayRow & { repeat: boolean }
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
const join = (...s: string[]) => s.filter(Boolean).join(' ・ ')

export function useHomeOwn(o: {
  personal: Readonly<Ref<Mine | null>>, groups: Readonly<Ref<Team | null>>, today: Readonly<Ref<string>>
  split: () => boolean     // 人のいる店（非公開と断る）
  check: (title: string, mark: () => Promise<boolean>, back: () => unknown) => unknown
}) {
  const mineRow = (p: Mine, t: PersonalItem): OwnRow => {
    const repeat = t.repeat !== 'once', done = p.done(t)
    return { key: `my:${t.id}`, id: t.id, src: 'mine', title: t.text, time: t.time ?? '', who: 'me', late: !done && !repeat && (t.end || t.day) < o.today.value, done, repeat, markable: true, bars: stepsBar(stepsOn(t, repeat ? p.today : t.day)),
      sub: join(clock(t), o.split() ? '非公開' : '', repeat || t.end || t.day !== p.today ? p.describe(t) : '') }
  }
  const teamRow = (t: GroupItem): OwnRow => ({
    key: `team:${t.id}`, id: t.id, src: 'team', title: t.text, time: t.time ?? '', who: t.mine ? 'me' : 'others', late: t.percent < 100 && t.day < o.today.value, done: t.percent === 100, repeat: !!t.rule, markable: !!t.mine && !t.mine.done, bars: t.mine && !t.mine.done ? stepsBar(ticked(t, t.mine.ticks)) : [],
    sub: join(clock(t), `全員完了 ${t.percent}%`, t.start ? `${md(t.start)}〜${md(t.day)}` : t.day === o.today.value ? '' : `${md(t.day)}まで`, t.mine?.done && t.percent < 100 ? '自分は完了' : ''),
  })
  const rows = computed((): OwnRow[] => {
    const p = o.personal.value, g = o.groups.value
    const mine = p?.ready ? p.items.filter(t => p.scheduled(t) && (!p.done(t) || t.repeat !== 'once' || t.day === p.today)).map(t => mineRow(p, t)) : []
    // 終わった全員完了は、期限の日のうちだけ完了済みに残す（それ以降は業務管理の履歴）。繰り返しの過ぎた回は、済んでいなくても持ち越さない
    const team = g?.ready ? g.items.filter(t => t.percent < 100 && !t.rule || t.day >= o.today.value).map(teamRow) : []
    return [...mine, ...team]
  })
  // 押したとき・戻すときは、今の一覧から探し直す（版が変わっているため）
  const mineOf = (id: string) => o.personal.value?.items.find(t => t.id === id), teamOf = (id: string) => o.groups.value?.items.find(t => t.id === id)
  function check(r: TodayRow) {
    const p = o.personal.value, g = o.groups.value, t = mineOf(r.id), x = teamOf(r.id)
    if (r.src === 'mine' && p && t) o.check(t.text, () => p.toggle(t), () => { const now = mineOf(r.id); if (now && p.done(now)) void p.toggle(now) })
    else if (r.src === 'team' && g && x) o.check(x.text, () => g.toggle(x), () => { const now = teamOf(r.id); if (now?.mine?.done) void g.toggle(now) })
  }
  function open(r: TodayRow) {
    const t = mineOf(r.id), x = teamOf(r.id)
    if (r.src === 'mine' && t) o.personal.value?.open(t)
    else if (r.src === 'team' && x) o.groups.value?.show(x)
  }
  return { once: computed(() => rows.value.filter(r => !r.repeat)), repeat: computed(() => rows.value.filter(r => r.repeat)), check, open }
}
