// 業務を追加が受け取る中身を型に絞る（形の合わないものは無いものとして扱う）
import { describe, it, expect } from 'vitest'
import { asTemplate, asChecklistRef, asChecklist, asTask, asDraft } from './taskFormInput'

describe('taskFormInput', () => {
  it('お気に入り: 名前が無ければ無いもの。中身は型の合うものだけ', () => {
    expect(asTemplate(null)).toBeNull()
    expect(asTemplate({ kind: 'routine' })).toBeNull()
    expect(asTemplate({ kind: 'routine', name: 'ゴミ出し', data: { repeat: 'weekly', repeatDays: '1,4', dueTimes: ['22:00', 3], items: [{ id: 'a', text: '袋' }, { text: 1 }], assign: { mode: 'person', id: 's1' } } }))
      .toEqual({ kind: 'routine', name: 'ゴミ出し', data: { note: undefined, dueTime: undefined, dueTimes: ['22:00'], items: [{ id: 'a', text: '袋' }], repeat: 'weekly', repeatDays: '1,4', assign: { mode: 'person', id: 's1' } } })
    expect(asTemplate({ name: 'x' })).toEqual({ kind: undefined, name: 'x', data: undefined })
  })

  it('チェック表（ひな形）', () => {
    expect(asChecklistRef({ data: {} })).toBeNull()
    expect(asChecklistRef({ name: '開店', data: { items: [{ text: '看板' }] } })).toEqual({ name: '開店', data: { items: [{ id: undefined, text: '看板' }] } })
  })

  it('定期: id と名前が要る。時刻の空は null、お休みは true のときだけ', () => {
    expect(asChecklist({ name: '朝' })).toBeNull()
    expect(asChecklist({ id: 'c1', name: '朝', dueTimes: ['09:00', null, 5], paused: 1, assign: 'person', assigneeId: 's1', startDate: '2026-01-01', repeat: 'daily' }))
      .toEqual({ id: 'c1', name: '朝', items: undefined, repeat: 'daily', repeatDays: undefined, startDate: '2026-01-01', dueTimes: ['09:00', null, null], assign: 'person', assigneeId: 's1', paused: false })
  })

  it('やること・イベント: id と文が要る。日付は null も受ける', () => {
    expect(asTask({ id: 't1' })).toBeNull()
    expect(asTask({ id: 't1', text: '修理', date: null, deadline: '2026-12-28', progress: 'doing', visibility: 'admins', note: 3 }))
      .toEqual({ id: 't1', text: '修理', note: undefined, date: null, dueTime: undefined, endTime: undefined, timeMode: undefined, notifyDone: false, createdById: undefined, deadline: '2026-12-28', progress: 'doing', assign: undefined, assigneeId: undefined, visibility: 'admins' })
  })

  it('預けた中身: 項目は id と文のあるものだけ。曜日は数だけ', () => {
    expect(asDraft('x')).toBeNull()
    expect(asDraft({ name: 'a', kind: 'progress', adminsOnly: 'yes', weekdays: [1, '2'], monthDays: ['3', 4], items: [{ id: 'x', text: '冷蔵' }, { text: '冷凍' }], itemsName: '棚卸' }))
      .toMatchObject({ name: 'a', kind: 'progress', adminsOnly: false, weekdays: [1], monthDays: ['3'], items: [{ id: 'x', text: '冷蔵' }], itemsName: '棚卸' })
  })
})
