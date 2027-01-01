// ホームの種類: 下のボタンの件数の出し方と、終わったあとの案内（UX-001）
import { it, expect } from 'vitest'
import { KINDS, kindTile, kindView } from './useHomeKinds.js'

const Z = { left: 0, total: 0 }
const all = x => ({ past: Z, today: Z, routine: Z, prog: Z, future: Z, someday: Z, ...x })
const tile = (c, load = 'ok') => { const t = kindTile(KINDS[0], c, load); return [t.text, t.short, t.on, t.late] }

it('残りの数・全部済み・無し・予定だけ・読めていない、を分ける。中身の無いものは押せない', () => {
  expect(tile({ left: 3, total: 5, late: true })).toEqual(['3', '3', true, true])
  expect(tile({ left: 0, total: 5, late: true })).toEqual(['済み', '済', true, false])
  expect(tile(Z)).toEqual(['なし', '0', false, false])
  expect(tile({ ...Z, extra: 1 })).toEqual(['0', '0', true, false])
  expect(tile(Z, 'loading')).toEqual(['…', '…', false, false])
  expect(tile(Z, 'failed')).toEqual(['—', '—', false, false])
})
it('要確認は残りに足さず印にする。残っている間は全部終わったと言わず、今日へ案内する', () => {
  const t = kindTile(KINDS[1], { left: 0, total: 2, alert: 1 }, 'ok')
  expect([t.text, t.alert, t.on]).toEqual(['済み', true, true])
  expect(kindTile(KINDS[1], { ...Z, alert: 1 }, 'ok')).toMatchObject({ text: '0', on: true })
  const c = all({ today: { left: 0, total: 2, alert: 1 }, routine: { left: 0, total: 1 } })
  expect(kindView('today', 'today', c, 'ok')).toMatchObject({ alert: true, allDone: false, next: null })
  expect(kindView('routine', 'routine', c, 'ok')).toMatchObject({ alert: false, allDone: false, next: { k: 'today', title: '要確認', left: 1 } })
})
it('次は、期限超過・今日・繰り返しの順で残りのあるもの。3つとも終わったら全部終わり', () => {
  const c = all({ today: { left: 0, total: 2 }, routine: { left: 3, total: 4 }, prog: { left: 1, total: 1 } })
  expect(kindView('today', 'today', c, 'ok')).toMatchObject({ show: true, next: { k: 'routine', left: 3 }, allDone: false })
  expect(kindView('prog', 'today', c, 'ok')).toMatchObject({ show: false, next: null, allDone: false })
  const d = all({ today: { left: 0, total: 2 } })
  expect(kindView('today', 'today', d, 'ok')).toMatchObject({ next: null, allDone: true })
  expect(kindView('today', 'today', d, 'loading').allDone, '読めるまでは終わったと言わない').toBe(false)
  expect(kindView('today', 'today', all(), 'ok').allDone, '何も無い日は「今はありません」').toBe(false)
})
