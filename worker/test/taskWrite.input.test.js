// taskWriteCheck が手順（steps）の中身をどう読むかの固定（TS へ移す前の JS の動きに合わせる。TS-001）
import { describe, it, expect } from 'vitest'
import { taskWriteCheck } from '../src/taskWrite.js'

const row = (steps) => ({
  id: 't1', created_by: 'A', created_by_id: 'u1', assign_mode: 'person', assignee_id: 'u3', done_at: null, done_by_id: null,
  deleted_at: null, prev_done_at: null, prev_done_by_id: null, kind: null, visibility: null, progress: 'doing',
  task_date: '2026-12-13', body: 'やること', due_time: null, end_time: null, category: null, deadline: null,
  wait_note: null, steps_json: steps, note: null,
})
const body = (steps) => ({ assign: 'person', assigneeId: 'u3', progress: 'doing', date: '2026-12-13', text: 'やること', steps })
// 担当でも作った人でも管理者でもないスタッフ: 手順を変えると断られる
const staff = { id: 'u2', ctx: {}, staff: {} }
const can = () => false
const DENY = '進み具合を変えられるのは、担当の人・作った人・管理者だけです'
const check = (r, b) => taskWriteCheck(row(r), body(b), staff, can, '2026-12-13T03:00:00.000Z')

describe('taskWriteCheck の手順の読み方', () => {
  it('前後の空白・done の真偽の書き方は同じ手順として扱う', () => {
    expect(check('[{"id":"a","text":"x","done":false}]', [{ id: 'a', text: ' x ', done: 0 }])).toEqual({ keepPrev: null })
  })
  it('手順の文が変われば断る', () => {
    expect(check('[{"id":"a","text":"x","done":false}]', [{ id: 'a', text: 'y', done: false }])).toEqual({ deny: DENY })
  })
  it('null・文字・数の手順は、どれも中身の無い手順として同じに読む', () => {
    expect(check('[null,5]', ['s', null])).toEqual({ keepPrev: null })
  })
  it('読めない JSON・配列でない値は手順なしと同じ', () => {
    expect(check('{oops', undefined)).toEqual({ keepPrev: null })
    expect(check('{"id":"a"}', 'nope')).toEqual({ keepPrev: null })
  })
  it('id・done だけが違っても断る', () => {
    expect(check('[{"id":"a","text":"x"}]', [{ id: 'b', text: 'x' }])).toEqual({ deny: DENY })
    expect(check('[{"id":"a","text":"x"}]', [{ id: 'a', text: 'x', done: true }])).toEqual({ deny: DENY })
  })
})
