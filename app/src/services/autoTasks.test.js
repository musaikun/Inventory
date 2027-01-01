// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
import { describe, it, expect } from 'vitest'
import { planAutoTasks, stillWanted, autoPrefix, autoKindOf, AUTO_BY } from './autoTasks.js'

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
  it('前に人が消した行は無いものとして、条件がそろえば別の id で出し直す（今は消せない・User 2026-12-06）', () => {
    const route = { id: P + 'route', doneAt: 'x', doneBy: AUTO_BY }
    const gone = { id: P + 'unrouted', deletedAt: '2026-11-28T00:00:00Z', text: '導線に入っていない品目 4件' }
    expect(planAutoTasks(S({ hasItems: true, places: 3, missing: 9 }), [route, gone]))
      .toEqual([expect.objectContaining({ op: 'add', id: P + 'unrouted_x1', text: '導線に入っていない品目 9件' })])
    expect(planAutoTasks(S(), [{ id: P + 'items', deletedAt: 'x' }])).toEqual([expect.objectContaining({ op: 'add', id: P + 'items_x1' })])
    // 導線（route）の行と、入っていない品目（unrouted）の行は混ざらない
    expect(planAutoTasks(S({ hasItems: true }), [gone])).toEqual([expect.objectContaining({ op: 'add', id: P + 'route' })])
  })
  it('前の日に始めて終えていない棚卸・発注: セッションごとに出し、終えたら済み（User 2026-12-06）', () => {
    const st = { id: 's_abc', day: '2026-11-27' }
    expect(planAutoTasks(S({ hasItems: true, places: 1, staleStock: st }), [{ id: P + 'route', doneAt: 'x' }]))
      .toEqual([{ op: 'add', id: P + 'stock_s_abc', text: '棚卸が開いたままです（11/27から）', note: expect.any(String) }])
    const open = { id: P + 'stock_s_abc', date: '2026-11-28', text: '棚卸が開いたままです（11/27から）' }
    expect(planAutoTasks(S({ hasItems: true, places: 1, staleStock: st }), [{ id: P + 'route', doneAt: 'x' }, open]))
      .toEqual([{ op: 'patch', id: open.id, fields: { date: '2026-11-29' } }])
    expect(planAutoTasks(S({ hasItems: true, places: 1, staleStock: null }), [{ id: P + 'route', doneAt: 'x' }, open]))
      .toEqual([{ op: 'done', id: open.id }])
    const next = { id: 's_def', day: '2026-11-28' }
    expect(planAutoTasks(S({ hasItems: true, places: 1, staleStock: next }), [{ id: P + 'route', doneAt: 'x' }, { ...open, doneAt: 'y' }]))
      .toEqual([expect.objectContaining({ op: 'add', id: P + 'stock_s_def' })])
    expect(planAutoTasks(S({ hasItems: true, places: 1, staleOrder: { id: 'o1', day: '2026-11-28' } }), [{ id: P + 'route', doneAt: 'x' }]))
      .toEqual([expect.objectContaining({ op: 'add', id: P + 'order_o1', text: '発注が開いたままです（11/28から）' })])
  })
  it('非表示の候補: 数を出し、無くなれば済み。種類は id から分かる（User 2026-12-29）', () => {
    const base = { hasItems: true, places: 2 }, route = { id: P + 'route', doneAt: 'x' }
    expect(planAutoTasks(S({ ...base, hide: 2 }), [route])).toEqual([{ op: 'add', id: P + 'hide', text: '非表示の候補 2件', note: expect.any(String) }])
    const open = { id: P + 'hide', date: '2026-11-29', text: '非表示の候補 2件' }
    expect(planAutoTasks(S({ ...base, hide: 0 }), [route, open])).toEqual([{ op: 'done', id: open.id, fields: { text: '非表示の候補（全部確かめました）' } }])
    expect(planAutoTasks(S({ ...base, hide: 2 }), [route, { ...open, doneAt: 'y' }]), '人が済みにしたら、増えるまで出さない').toEqual([])
    expect(['hide', 'unrouted_x1', 'stale_2026-10-30', 'other'].map(k => autoKindOf('ABC123', P + k))).toEqual(['hide', 'unrouted', 'stale', null])
    expect(autoKindOf('OTHER1', P + 'hide')).toBe(null)
  })
  it('済んだ「品目を用意する」「導線を決める」は作り直さない。店舗コードが無ければ何もしない', () => {
    expect(planAutoTasks(S(), [{ id: P + 'items', doneAt: 'x', doneBy: '店長' }])).toEqual([])
    expect(planAutoTasks(S({ code: '' }), [])).toEqual([])
    expect(autoPrefix('a/b c')).toBe('auto_abc_')
  })
  it('棚卸が1か月以上ない: 最後の棚卸から30日で出す。棚卸を完了すると済み（User 2026-12-07）', () => {
    const route = { id: P + 'route', doneAt: 'x', doneBy: AUTO_BY }
    const base = { hasItems: true, places: 2, missing: 0 }
    expect(planAutoTasks(S({ ...base, lastStock: '2026-11-01' }), [route]), '29日はまだ').toEqual([])
    expect(planAutoTasks(S({ ...base, lastStock: '2026-10-30' }), [route]))
      .toEqual([{ op: 'add', id: P + 'stale_2026-10-30', text: '棚卸が1か月以上ありません（最後は 10/30）', note: expect.any(String) }])
    const open = { id: P + 'stale_2026-10-30', date: '2026-11-28', text: '棚卸が1か月以上ありません（最後は 10/30）' }
    expect(planAutoTasks(S({ ...base, lastStock: '2026-10-30' }), [route, open]))
      .toEqual([{ op: 'patch', id: open.id, fields: { date: '2026-11-29' } }])
    expect(planAutoTasks(S({ ...base, lastStock: '2026-11-29' }), [route, open]), '棚卸をした').toEqual([{ op: 'done', id: open.id }])
    expect(planAutoTasks(S({ ...base, lastStock: null }), [route]), '棚卸の記録が無い端末では出さない').toEqual([])
  })
})

describe('済みにしたお知らせを戻せるか（User 2026-12-26）', () => {
  const done = (k, at = '2026-11-29T01:00:00Z') => ({ id: P + k, date: '2026-11-29', text: '', doneAt: at })
  it('途中の棚卸・発注は、続いている間だけ。完了・破棄したものと、前の回のものは戻せない', () => {
    const open = S({ hasItems: true, places: 1, staleStock: { id: 'S2', day: '2026-11-28' }, staleOrder: { id: 'O1', day: '2026-11-28' } })
    expect([done('stock_S2'), done('stock_S1'), done('order_O1')].map(t => stillWanted(open, t, []))).toEqual([true, false, true])
    const ended = S({ hasItems: true, places: 1 })
    expect([done('stock_S2'), done('order_O1')].map(t => stillWanted(ended, t, []))).toEqual([false, false])
  })
  it('店に1つのものは、条件が続いているときのいちばん新しい1件だけ', () => {
    const a = done('unrouted', '2026-11-01T00:00:00Z'), b = done('unrouted_x', '2026-11-20T00:00:00Z'), s = S({ hasItems: true, places: 1, missing: 2 })
    expect([a, b].map(t => stillWanted(s, t, [a, b]))).toEqual([false, true])
    expect(stillWanted(S({ hasItems: true, places: 1 }), b, [a, b])).toBe(false)
  })
})
