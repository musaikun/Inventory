// 棚卸の下書きの形と読み書き（utils/draftShape.ts）。壊れた値・古い形でも止まらず、今までと同じ品目だけを返す。
import { describe, it, expect } from 'vitest'
import { readDraft, encodeDraft, draftKey, DRAFT_PREFIX } from './draftShape.js'

describe('draftShape', () => {
  it('キーはセッション ID の前に頭を付ける', () => {
    expect(DRAFT_PREFIX).toBe('inv_draft_')
    expect(draftKey('s1')).toBe('inv_draft_s1')
  })

  it('新しい形を読む。書いたものを読み戻せる', () => {
    const raw = encodeDraft({ inv: { トマト: { qty: 3, unit: '個', enteredBy: 'A', updatedAt: 9 } }, notes: { トマト: { text: 'x' } }, activeMs: 5000, audit: [{ id: 'a1' }] })
    expect(readDraft(raw)).toEqual({
      activeMs: 5000, audit: [{ id: 'a1' }], notes: { トマト: { text: 'x' } },
      items: [{ name: 'トマト', qty: 3, unit: '個', enteredBy: 'A', updatedAt: 9 }],
    })
  })

  it('古い形（品目がそのまま並ぶ）も読む', () => {
    const r = readDraft(JSON.stringify({ なす: { qty: 2, unit: '本' } }))
    expect(r.items).toEqual([{ name: 'なす', qty: 2, unit: '本', enteredBy: undefined, updatedAt: undefined }])
    expect(r.activeMs).toBeNull()
  })

  it('qty の無い品目・物でない品目は外す。qty が null の品目は残す（未入力に戻した印）', () => {
    const r = readDraft(JSON.stringify({ inv: { a: { unit: '個' }, b: 5, c: null, d: 'x', e: { qty: null } } }))
    expect(r.items.map(i => i.name)).toEqual(['e'])
  })

  it('JSON でなければ null。null・数の JSON は空の下書き', () => {
    expect(readDraft('{')).toBeNull()
    expect(readDraft('null')).toEqual({ activeMs: null, audit: undefined, notes: undefined, items: [] })
    expect(readDraft('5').items).toEqual([])
  })

  it('稼働時間が数でなければ null', () => {
    expect(readDraft(JSON.stringify({ inv: {}, activeMs: '5000' })).activeMs).toBeNull()
  })
})
