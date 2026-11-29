import { describe, it, expect } from 'vitest'
import { planAutoTasks, autoPrefix, AUTO_BY } from './autoTasks.js'

const S = (o = {}) => ({ code: 'ABC123', today: '2026-11-29', stamp: 'x1', hasItems: false, places: 0, missing: 0, ...o })
const P = autoPrefix('ABC123')

describe('自動で登録するやること（User決定 2026-11-29）', () => {
  it('品目が無い店: 品目を用意する。品目が入ったら済み、導線を決めるが出る', () => {
    expect(planAutoTasks(S(), [])).toEqual([{ op: 'add', id: P + 'items', text: '品目を用意する', note: expect.any(String) }])
    const items = { id: P + 'items', date: '2026-11-29', text: '品目を用意する' }
    const a = planAutoTasks(S({ hasItems: true }), [items])
    expect(a).toContainEqual({ op: 'done', id: P + 'items' })
    expect(a).toContainEqual(expect.objectContaining({ op: 'add', id: P + 'route', text: '棚卸の導線を決める' }))
  })
  it('導線に入っていない品目: 数を直し、日付を今日へ送る。0件で済み', () => {
    const route = { id: P + 'route', doneAt: 'x', doneBy: AUTO_BY, text: '棚卸の導線を決める' }
    expect(planAutoTasks(S({ hasItems: true, places: 3, missing: 4 }), [route]))
      .toEqual([{ op: 'add', id: P + 'unrouted', text: '導線に入っていない品目 4件', note: expect.any(String) }])
    const u = { id: P + 'unrouted', date: '2026-11-27', text: '導線に入っていない品目 4件' }
    expect(planAutoTasks(S({ hasItems: true, places: 3, missing: 2 }), [route, u]))
      .toEqual([{ op: 'patch', id: u.id, fields: { text: '導線に入っていない品目 2件', date: '2026-11-29' } }])
    expect(planAutoTasks(S({ hasItems: true, places: 3, missing: 0 }), [route, u]))
      .toEqual([{ op: 'done', id: u.id, fields: { text: '導線に入っていない品目（全部入りました）' } }])
  })
  it('自動で済んだあと、品目を新しくして入っていないものが出たら登録し直す。人が済みにしたときは数が増えたときだけ', () => {
    const route = { id: P + 'route', doneAt: 'x', doneBy: AUTO_BY }
    const auto = { id: P + 'unrouted', doneAt: '2026-11-28T00:00:00Z', doneBy: '店長', text: '導線に入っていない品目（全部入りました）' }
    expect(planAutoTasks(S({ hasItems: true, places: 3, missing: 1 }), [route, auto]))
      .toEqual([expect.objectContaining({ op: 'add', id: P + 'unrouted_x1', text: '導線に入っていない品目 1件' })])
    const byHand = { ...auto, text: '導線に入っていない品目 4件' }
    expect(planAutoTasks(S({ hasItems: true, places: 3, missing: 4 }), [route, byHand])).toEqual([])
    expect(planAutoTasks(S({ hasItems: true, places: 3, missing: 5 }), [route, byHand]))
      .toEqual([expect.objectContaining({ op: 'add', id: P + 'unrouted_x1' })])
  })
  it('人が消したら、その種類は二度と出さない', () => {
    const route = { id: P + 'route', doneAt: 'x', doneBy: AUTO_BY }
    const gone = { id: P + 'unrouted', deletedAt: '2026-11-28T00:00:00Z', text: '導線に入っていない品目 4件' }
    expect(planAutoTasks(S({ hasItems: true, places: 3, missing: 9 }), [route, gone])).toEqual([])
    expect(planAutoTasks(S(), [{ id: P + 'items', deletedAt: 'x' }])).toEqual([])
    // 導線（route）の行と、入っていない品目（unrouted）の行は混ざらない
    expect(planAutoTasks(S({ hasItems: true }), [gone])).toEqual([expect.objectContaining({ op: 'add', id: P + 'route' })])
  })
  it('済んだ「品目を用意する」「導線を決める」は作り直さない。店舗コードが無ければ何もしない', () => {
    expect(planAutoTasks(S(), [{ id: P + 'items', doneAt: 'x', doneBy: '店長' }])).toEqual([])
    expect(planAutoTasks(S({ code: '' }), [])).toEqual([])
    expect(autoPrefix('a/b c')).toBe('auto_abc_')
  })
})
