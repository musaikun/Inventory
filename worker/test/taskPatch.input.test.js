// やることの「変えたところだけ」（worker/src/taskPatch）は、D1 の行と端末から届いた送信を受ける。
// 送信や手順（steps）が崩れた形のときの今の動きを留める（TS-001 段階2 で型を付ける前。正しい形は src/taskPatch.test.js）
import { describe, it, expect } from 'vitest'
import { mergeTaskPatch, taskRowToBody, serverUpdatedAt } from '../src/taskPatch.js'

const row = {
  id: 't1', task_date: '2026-12-01', body: '掃除', created_by: 'A', created_by_id: 'a', created_at: '2026-12-01T00:00:00.000Z',
  done_at: null, done_by: null, done_by_id: null, deleted_at: null, updated_at: '2026-12-01T00:00:00.000Z',
  steps_json: JSON.stringify([{ id: 's1', text: '床', done: false }]),
}
const NOW = '2026-12-02T00:00:00.000Z'

describe('taskPatch の崩れた入力', () => {
  it('送信が物でない・changed が並びでなければ、今の行のまま（時刻だけサーバーの今）', () => {
    for (const b of [null, undefined, 'x', 1, [], { changed: 'text', text: 'x' }]) {
      const r = mergeTaskPatch(row, b, NOW)
      expect(r).toEqual({ body: { ...taskRowToBody(row), updatedAt: NOW }, conflicts: [] })
    }
  })
  it('知らない項目の名前・文字でない名前は無視する。名前は文字にして引く', () => {
    expect(mergeTaskPatch(row, { changed: ['nope', 1, null, ['text']], text: 'x' }, NOW).body.text).toBe('x')
    expect(mergeTaskPatch(row, { changed: ['nope', 1, null], text: 'x' }, NOW).body.text).toBe('掃除')
  })
  it('Object の項目の名前（constructor・toString・__proto__ など）も知らない名前として無視する（BUG-001。前は投げて 500）', () => {
    for (const k of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
      const r = mergeTaskPatch(row, { changed: [k, 'text'], text: 'x', [k]: 'y' }, NOW)
      expect(r.body.text).toBe('x')
      expect(Object.hasOwn(r.body, k)).toBe(false)
    }
  })
  it('送られた値が無ければ null。restore は true のときだけ・pushEndpoint は文字のときだけ', () => {
    const r = mergeTaskPatch(row, { changed: ['note'], restore: 'yes', pushEndpoint: 5 }, NOW).body
    expect(r.note).toBe(null)
    expect('restore' in r).toBe(false)
    expect('pushEndpoint' in r).toBe(false)
  })
  it('base が物でなければ競合を見ない', () => {
    for (const base of [null, 'x', 1, true]) {
      expect(mergeTaskPatch(row, { changed: ['text'], text: 'x', base }, NOW).conflicts).toEqual([])
    }
    expect(mergeTaskPatch(row, { changed: ['text'], text: 'x', base: ['y'] }, NOW).conflicts).toEqual([])
    expect(mergeTaskPatch(row, { changed: ['text'], text: 'x', base: { text: 'y' } }, NOW).conflicts).toEqual(['text'])
  })
  it('手順の比べ方: 文字の JSON も並びも同じ。崩れた手順は空・欠けた項目は空の文字', () => {
    const steps = [{ id: 's1', text: '床 ', done: 0 }]
    expect(mergeTaskPatch(row, { changed: ['steps'], steps: [{ id: 's1', text: 'x' }], base: { steps } }, NOW).conflicts).toEqual([])
    expect(mergeTaskPatch(row, { changed: ['steps'], steps: [], base: { steps: JSON.stringify(steps) } }, NOW).conflicts).toEqual([])
    expect(mergeTaskPatch(row, { changed: ['steps'], steps: [], base: { steps: '{' } }, NOW).conflicts).toEqual(['steps'])
    // 物でない手順の1件は、id・text が空の文字・done が false の1件として比べる
    expect(mergeTaskPatch({ ...row, steps_json: '[1]' }, { changed: ['steps'], steps: [], base: { steps: ['a'] } }, NOW).conflicts).toEqual([])
    expect(mergeTaskPatch({ ...row, steps_json: '{' }, { changed: ['steps'], steps: [1], base: { steps: ['a', null] } }, NOW).conflicts).toEqual(['steps'])
  })
  it('行の手順の JSON が崩れていれば空の並び', () => {
    expect(taskRowToBody({ ...row, steps_json: '{' }).steps).toEqual([])
    expect(taskRowToBody({ ...row, steps_json: '{"a":1}' }).steps).toEqual([])
    expect(taskRowToBody({ ...row, steps_json: null }).steps).toEqual([])
  })
  it('前の時刻が読めなければサーバーの今', () => {
    expect(serverUpdatedAt(null, NOW)).toBe(NOW)
    expect(serverUpdatedAt('x', NOW)).toBe(NOW)
  })
})
