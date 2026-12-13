// config の書き換えに要る権限（worker/src/configGuard）は、D1 の前の設定と端末から届いた設定を受ける。
// 設定や項目が崩れた形（物でない・配列でない）のときの今の動きを留める（TS-001 段階2 で型を付ける前。正しい形は src/configGuard.test.js）
import { describe, it, expect } from 'vitest'
import { configChangePerms } from '../src/configGuard.js'

const cfg = {
  order: ['a', 'b'], units: { a: 'kg' }, tagsA: { a: ['x'] }, axisNames: ['棚', ''], axisGroupsA: ['x'],
  hiddenItems: ['b'], reorderPoints: { a: 1 }, orderSchedules: [{ d: 1 }], orderAssumptions: { lead: 1 },
  routeMore: ['a'], axisItemOrderA: ['b', 'a'],
}

describe('configChangePerms の崩れた設定', () => {
  it('前も今も物でなければ何も要らない', () => {
    for (const v of [null, undefined, 'x', 1, true, [], ['a']]) expect(configChangePerms(v, v)).toEqual([])
    expect(configChangePerms(null, 'x')).toEqual([])
  })
  it('前が物でなければ空の設定として比べる（品目は消えない・並びの名前と発注の設定だけ見る）', () => {
    for (const v of [null, undefined, 'x', 5, ['a']]) expect(configChangePerms(v, cfg)).toEqual(['sort', 'orderSettings'])
  })
  it('今が物でなければ空の設定として比べる', () => {
    for (const v of [null, undefined, 'x', 5, ['a']]) expect(configChangePerms(cfg, v)).toEqual(['item.admin', 'sort', 'orderSettings'])
  })
  it('並び・非表示・並びの名前が配列でなければ空として扱う', () => {
    expect(configChangePerms({ ...cfg, order: 'a' }, { ...cfg, order: 'a' })).toEqual([])
    expect(configChangePerms(cfg, { ...cfg, hiddenItems: 'b' })).toEqual(['item.edit'])
    expect(configChangePerms(cfg, { ...cfg, axisNames: '棚' })).toEqual(['sort'])
    expect(configChangePerms({ ...cfg, axisNames: null }, { ...cfg, axisNames: ['', ''] })).toEqual([])
  })
  it('品目ごとの表が物でなければ空として扱う', () => {
    expect(configChangePerms(cfg, { ...cfg, units: ['kg'] })).toEqual(['item.edit'])
    expect(configChangePerms({ ...cfg, units: 'kg' }, { ...cfg, units: {} })).toEqual([])
  })
  it('並びの名前の空・null・偽は空の名前と同じ', () => {
    expect(configChangePerms({ ...cfg, axisNames: ['棚', null] }, { ...cfg, axisNames: ['棚', 0] })).toEqual([])
  })
  it('導線の「まだ他にある」と品目の並びは、前が配列のときだけ比べる', () => {
    expect(configChangePerms({ ...cfg, routeMore: 'a' }, { ...cfg, routeMore: [] })).toEqual([])
    expect(configChangePerms(cfg, { ...cfg, routeMore: 'a' })).toEqual(['sort'])
    expect(configChangePerms({ ...cfg, axisItemOrderA: 'x' }, { ...cfg, axisItemOrderA: ['a', 'b'] })).toEqual([])
    expect(configChangePerms(cfg, { ...cfg, axisItemOrderA: null })).toEqual(['sort'])
  })
  it('品目の名前が文字でなくても、表の中は名前を文字にして引く', () => {
    expect(configChangePerms({ order: [1], units: { 1: 'kg' } }, { order: [1], units: { 1: 'g' } })).toEqual(['item.edit'])
  })
})
