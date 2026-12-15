// ルームが保存・中継する設定の形（normalizeConfig・keepImagesFromPrevious・canGrantHost）。
// RoomDO から roomConfig.ts へ移しても同じ結果・同じ落ち方になること（REF-001）
import { describe, it, expect } from 'vitest'
import { normalizeConfig, keepImagesFromPrevious, canGrantHost } from '../src/RoomDO.js'

const throwsLike = (fn) => { try { return { v: fn() } } catch (e) { return { err: e.constructor.name } } }

describe('normalizeConfig', () => {
  it('空・既定: 足りない項目は空の形で埋め、古い端末が知らない項目は載せない', () => {
    expect(normalizeConfig()).toEqual({
      order: [], isCustom: false, units: {}, prices: {}, categories: {}, codes: {}, categoryCodes: {}, prevMonths: {},
      lotSizes: {}, reorderPoints: {}, replenishTargets: {}, images: {}, orderSchedules: [], orderAssumptions: null,
      importExcluded: null, dictionary: {}, manualItems: [], axisNames: ['', ''], tagsA: {}, tagsB: {}, axisGroupsA: [],
      axisGroupsB: [], hiddenItems: [], hiddenAuto: [], hiddenAt: {}, tagsArchiveA: {}, tagsArchiveB: {},
    })
    expect(normalizeConfig({})).toEqual(normalizeConfig())
  })

  it('形の違う値は捨て、形の合う値はそのまま通す', () => {
    const src = {
      order: ['a'], isCustom: 1, units: { a: '個' }, images: ['x'], orderAssumptions: [1], importExcluded: { rows: [1] },
      itemAdded: { a: 1 }, itemIds: [], itemAliases: { x: 'y' }, notDuplicates: [['a', 'b']], packs: null,
      axisItemOrderA: ['a'], axisItemOrderB: 'x', axisGroupsR: [], tagsR: [], axisItemOrderR: {}, tagsArchiveR: { r: 1 }, routeMore: [1],
      deletedItems: ['z'], hideCandidates: { a: 1 }, hiddenItems: 'x', prices: null, dictionary: 0,
    }
    const out = normalizeConfig(src)
    expect(out).toMatchObject({
      order: ['a'], isCustom: true, units: { a: '個' }, images: {}, orderAssumptions: null, importExcluded: { rows: [1] },
      itemAdded: { a: 1 }, itemAliases: { x: 'y' }, notDuplicates: [['a', 'b']], axisItemOrderA: ['a'],
      axisGroupsR: [], tagsR: {}, axisItemOrderR: [], tagsArchiveR: { r: 1 }, routeMore: [1],
      deletedItems: ['z'], hideCandidates: { a: 1 }, hiddenItems: [], prices: {}, dictionary: 0,
    })
    expect('itemIds' in out || 'packs' in out || 'axisItemOrderB' in out).toBe(false)
    expect(out.order).toBe(src.order)
  })

  it('発注の予定: 曜日を整え、空の行を捨て、重なる id を付け直し、5件まで。古い1件の形も読む', () => {
    const out = normalizeConfig({ orderSchedules: [
      { id: 'x', name: ' 八百屋 ', days: [3, '1', 1, 7, -1, 2.5], deadline: '9:30' },
      { id: 'x', days: [0], deadline: 'nope' },
      { days: [] },
      { days: [6], deadline: ['10:00'] },
      { days: [1] }, { days: [2] }, { days: [3] }, { days: [4] },
    ] }).orderSchedules
    expect(out).toEqual([
      { id: 'x', name: '八百屋', days: [1, 3], deadline: '9:30' },
      { id: 'sch_1', name: '', days: [0], deadline: '' },
      { id: 'sch_2', name: '', days: [6], deadline: ['10:00'] },
      { id: 'sch_3', name: '', days: [1], deadline: '' },
      { id: 'sch_4', name: '', days: [2], deadline: '' },
    ])
    expect(normalizeConfig({ orderSchedule: { days: [2], deadline: '17:00' } }).orderSchedules)
      .toEqual([{ id: 'sch_0', name: '', days: [2], deadline: '17:00' }])
    expect(normalizeConfig({ orderSchedules: [], orderSchedule: { days: [] } }).orderSchedules).toEqual([])
  })

  it('null は JS の src.x と同じく投げる。文字・数は項目が無いものとして読む', () => {
    expect(throwsLike(() => normalizeConfig(null))).toEqual({ err: 'TypeError' })
    expect(normalizeConfig('abc')).toEqual(normalizeConfig())
    expect(normalizeConfig(5)).toEqual(normalizeConfig())
  })
})

describe('keepImagesFromPrevious', () => {
  const prev = { images: { a: 'i1' }, axisGroupsR: [1], tagsR: { a: 1 }, axisItemOrderR: ['a'], routeMore: [] }
  it('写真・導線を知らない古い端末の config では、前の値を引き継ぐ', () => {
    const next = normalizeConfig({ order: ['a'] })
    const out = keepImagesFromPrevious(next, { order: ['a'] }, prev)
    expect(out).toBe(next)
    expect(out).toMatchObject({ images: { a: 'i1' }, axisGroupsR: [1], tagsR: { a: 1 }, axisItemOrderR: ['a'], routeMore: [] })
    expect('tagsArchiveR' in out).toBe(false)
  })
  it('写真・導線を送った新しい端末の config は、そのまま（空でも）', () => {
    const src = { images: {}, axisGroupsR: [] }
    const out = keepImagesFromPrevious(normalizeConfig(src), src, prev)
    expect(out).toMatchObject({ images: {}, axisGroupsR: [], tagsR: {} })
  })
  it('前が無い・形が違うなら何もしない', () => {
    for (const p of [null, undefined, {}, { images: [] }, { images: null }, 'x']) {
      const next = normalizeConfig({})
      expect(keepImagesFromPrevious(next, {}, p)).toEqual(normalizeConfig({}))
    }
    const next = normalizeConfig({})
    expect(keepImagesFromPrevious(next, null, prev)).toMatchObject({ images: { a: 'i1' }, axisGroupsR: [1] })
  })
})

describe('canGrantHost', () => {
  it('PIN の店は D1 の確かめだけ。古い店は空室・同じ端末・ホスト不在', () => {
    expect(canGrantHost({ protectedStore: true, authOk: true, isEmpty: false })).toBe(true)
    expect(canGrantHost({ protectedStore: true, authOk: 1, isEmpty: true })).toBe(false)
    expect(canGrantHost({ protectedStore: false, isEmpty: false, sameDeviceHost: false, anyVerifiedHost: true })).toBe(false)
    expect(canGrantHost({ protectedStore: false, isEmpty: true, sameDeviceHost: false, anyVerifiedHost: true })).toBe(true)
    expect(canGrantHost({ protectedStore: false, isEmpty: false, sameDeviceHost: true, anyVerifiedHost: true })).toBe(true)
    expect(canGrantHost({ protectedStore: false, isEmpty: false, sameDeviceHost: false, anyVerifiedHost: false })).toBe(true)
  })
})
