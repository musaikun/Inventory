import { describe, it, expect } from 'vitest'
import { menuAlerts } from './menuAlerts.js'
const S = { unknown: false, stock: null, order: null, today: '2027-01-01', deadline: '', noRoute: false, missing: 0, hide: 0, join: 0 }
const t = s => menuAlerts({ ...S, ...s }).map(a => `${a.tile}:${a.title}`)

describe('メニューの「！」とお知らせの概要', () => {
  it('何も無ければ出さない', () => { expect(t({})).toEqual([]) })
  it('始まっている棚卸があれば、確認できないとは言わない。発注が始まっていれば締切は出さない', () => {
    expect(t({ unknown: true, stock: { id: 's', live: true }, order: { id: 'o', live: false }, deadline: '09:00' })).toEqual(['stock:棚卸を数えています', 'order:発注が中断中です'])
    expect(t({ unknown: true, deadline: '09:00' })).toEqual(['stock:棚卸の状態を確認できません', 'order:今日は発注日です（09:00締切）'])
  })
  it('品目整理・スタッフは数も出す', () => {
    expect(t({ noRoute: true, hide: 2, join: 1 })).toEqual(['sort:棚卸で数える順番が決まっていません', 'sort:非表示の候補 2件', 'staff:スタッフの参加の申請 1件'])
    expect(t({ missing: 3 })).toEqual(['sort:導線に入っていない品目 3件'])
  })
})
