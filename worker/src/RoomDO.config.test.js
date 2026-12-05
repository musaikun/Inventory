import { describe, it, expect } from 'vitest'
import { normalizeConfig, keepImagesFromPrevious } from './RoomDO.js'

describe('normalizeConfig（config中継の全フィールド保持）', () => {
  it('軸・非表示を含む全フィールドを保持する', () => {
    const src = {
      type: 'config',
      order: ['トマト'],
      units: { トマト: '個' },
      axisNames: ['場所', '仕入先'],
      tagsA: { トマト: ['冷蔵'] },
      tagsB: { トマト: ['八百屋'] },
      axisGroupsA: ['冷蔵', '常温'],
      axisGroupsB: ['八百屋'],
      axisItemOrderA: ['トマト'],
      deletedItems: ['なす'],
      hiddenItems: ['レタス'],
      reorderPoints: { トマト: 5 },
      replenishTargets: { トマト: 12 },
      orderSchedules: [{ id: 'a', name: '青果', days: [2, 5], deadline: '15:00' }],
      orderAssumptions: { leadDays: 1, safetyDays: 1, stockDays: 4, stockDaysByCategory: { 野菜: 2 } },
      importExcluded: { at: '2026-09-25T00:00:00Z', total: 1, rows: [{ name: '小計', reason: '合計・小計の行に見えます' }] },
      isCustom: true,
    }
    const out = normalizeConfig(src)
    expect(out.reorderPoints).toEqual({ トマト: 5 })
    // 補充目標と発注スケジュールもホスト→ゲストへ中継する（列挙漏れ＝事故B-01の再発防止）
    expect(out.replenishTargets).toEqual({ トマト: 12 })
    expect(out.orderSchedules).toEqual([{ id: 'a', name: '青果', days: [2, 5], deadline: '15:00' }])
    expect(out.orderAssumptions).toEqual({ leadDays: 1, safetyDays: 1, stockDays: 4, stockDaysByCategory: { 野菜: 2 } })
    expect(out.importExcluded.rows).toEqual([{ name: '小計', reason: '合計・小計の行に見えます' }])
    expect(out.axisNames).toEqual(['場所', '仕入先'])
    expect(out.tagsA).toEqual({ トマト: ['冷蔵'] })
    expect(out.tagsB).toEqual({ トマト: ['八百屋'] })
    expect(out.axisGroupsA).toEqual(['冷蔵', '常温'])
    expect(out.axisGroupsB).toEqual(['八百屋'])
    // 並び替えごとの品目の並び。古い端末が送らなければ載せない（受けた端末が作る）
    expect(out.axisItemOrderA).toEqual(['トマト'])
    expect('axisItemOrderB' in out).toBe(false)
    expect(out.deletedItems).toEqual(['なす'])
    expect(out.hiddenItems).toEqual(['レタス'])
    expect(out.order).toEqual(['トマト'])
    expect(out.isCustom).toBe(true)
  })

  it('欠損フィールドは安全な既定値になる', () => {
    const out = normalizeConfig({ order: ['A'] })
    expect(out.axisNames).toEqual(['', ''])
    expect(out.reorderPoints).toEqual({})
    expect(out.replenishTargets).toEqual({})
    expect(out.orderSchedules).toEqual([])
    expect(out.orderAssumptions).toBeNull()
    expect(out.importExcluded).toBeNull()
    expect(out.tagsA).toEqual({})
    expect(out.axisGroupsA).toEqual([])
    expect(out.hiddenItems).toEqual([])
    expect(out.isCustom).toBe(false)
  })

  it('非表示の候補（D-067）を中継する。送らない古い端末の設定には載せない', () => {
    expect(normalizeConfig({ order: ['A'], hideCandidates: { A: { by: 'x', at: 't' } } }).hideCandidates).toEqual({ A: { by: 'x', at: 't' } })
    expect('hideCandidates' in normalizeConfig({ order: ['A'] })).toBe(false)
  })

  it('order が配列でなければ空配列に正規化', () => {
    expect(normalizeConfig({}).order).toEqual([])
  })

  // R3-01: 発注スケジュールが DO 中継で脱落しないこと（B-01 再発防止）
  it('orderSchedules の days/deadline/name を正規化する', () => {
    const out = normalizeConfig({
      order: ['トマト'],
      orderSchedules: [
        { id: 's1', name: '  青果  ', days: [5, 1, 3, 3, 9, -1, 'x'], deadline: '15:00' },
        { id: 's2', name: 'あ'.repeat(30), days: [0], deadline: 'あ' },
      ],
    })
    expect(out.orderSchedules).toEqual([
      { id: 's1', name: '青果', days: [1, 3, 5], deadline: '15:00' },
      { id: 's2', name: 'あ'.repeat(20), days: [0], deadline: '' },
    ])
  })

  it('曜日が空の行は捨て、上限5件で切り捨てる', () => {
    const out = normalizeConfig({
      order: ['A'],
      orderSchedules: [
        { name: 'A', days: [1] }, { name: '空', days: [] }, { name: 'B', days: [2] },
        { name: 'C', days: [3] }, { name: 'D', days: [4] }, { name: 'E', days: [5] },
        { name: 'F', days: [6] },
      ],
    })
    expect(out.orderSchedules.map(s => s.name)).toEqual(['A', 'B', 'C', 'D', 'E'])
    // id が無い行にも表示キー用の id を必ず振る
    expect(out.orderSchedules.every(s => typeof s.id === 'string' && s.id)).toBe(true)
  })

  // 旧clientが送る単一形式も落とさない（version混在中のゲストを壊さない）
  it('旧・単一形式 orderSchedule は1件へ移行する', () => {
    const out = normalizeConfig({ order: ['A'], orderSchedule: { days: [3, 6], deadline: '10:30' } })
    expect(out.orderSchedules).toHaveLength(1)
    expect(out.orderSchedules[0].days).toEqual([3, 6])
    expect(out.orderSchedules[0].deadline).toBe('10:30')
  })

  it('orderSchedules 欠損・不正は空配列に落とす', () => {
    expect(normalizeConfig({ order: ['A'] }).orderSchedules).toEqual([])
    expect(normalizeConfig({ order: ['A'], orderSchedules: 'nope' }).orderSchedules).toEqual([])
    expect(normalizeConfig({ order: ['A'], orderSchedule: { days: 'nope', deadline: 'あ' } }).orderSchedules)
      .toEqual([])
  })
})

describe('normalizeConfig: 品目の画像', () => {
  it('images（品目→画像の参照）を中継で落とさない・形が違えば空にする', () => {
    expect(normalizeConfig({ images: { トマト: 'ABCD/' + 'a'.repeat(32) } }).images).toEqual({ トマト: 'ABCD/' + 'a'.repeat(32) })
    expect(normalizeConfig({ images: ['x'] }).images).toEqual({})
    expect(normalizeConfig({}).images).toEqual({})
  })
})

describe('keepImagesFromPrevious: 古い端末の config で写真を消さない', () => {
  const prev = { images: { トマト: 'ABCD/' + 'a'.repeat(32) } }
  it('images キーが無い（古い端末）なら前の写真を引き継ぐ', () => {
    const src = { order: ['トマト'] }
    expect(keepImagesFromPrevious(normalizeConfig(src), src, prev).images).toEqual(prev.images)
  })
  it('新しい端末が送った images（空でも）はそのまま使う', () => {
    const src = { order: ['トマト'], images: {} }
    expect(keepImagesFromPrevious(normalizeConfig(src), src, prev).images).toEqual({})
  })
})

describe('棚卸の導線（3つ目の枠・2026-10-30）', () => {
  const route = { axisGroupsR: ['冷蔵庫'], tagsR: { 牛乳: ['冷蔵庫'] }, axisItemOrderR: ['牛乳'], tagsArchiveR: { 牛乳: ['冷蔵庫'] }, routeMore: ['牛乳'] }
  it('新しい端末の導線はそのまま中継する', () => {
    const c = normalizeConfig({ order: ['牛乳'], ...route })
    expect(c.axisGroupsR).toEqual(['冷蔵庫'])
    expect(c.tagsR).toEqual({ 牛乳: ['冷蔵庫'] })
    expect(c.routeMore).toEqual(['牛乳'])
  })
  it('導線を知らない古い端末の config では、前の導線を引き継ぐ', () => {
    const src = { order: ['牛乳'], images: {} }
    const next = keepImagesFromPrevious(normalizeConfig(src), src, { ...route })
    expect(next.axisGroupsR).toEqual(['冷蔵庫'])
    expect(next.tagsR).toEqual({ 牛乳: ['冷蔵庫'] })
  })
  it('新しい端末が導線を空にしたら空にする', () => {
    const src = { order: ['牛乳'], images: {}, axisGroupsR: [], tagsR: {} }
    expect(keepImagesFromPrevious(normalizeConfig(src), src, { ...route }).axisGroupsR).toEqual([])
  })
})

describe('normalizeConfig: 品目の ID（ITEM-001）', () => {
  it('ID の表を中継する。持たない古い端末の送信では載せない（受けた端末が手元の対応を残す）', () => {
    expect(normalizeConfig({ order: ['トマト'], itemIds: { トマト: 'it_00000000000000aa' } }).itemIds).toEqual({ トマト: 'it_00000000000000aa' })
    expect('itemIds' in normalizeConfig({ order: ['トマト'] })).toBe(false)
  })
})

describe('normalizeConfig: 品目ごとのまとまり（ITEM-001 I-4b）', () => {
  it('まとまり（単価を含む）は中継しない。受けた端末が表から作り直す', () => {
    const out = normalizeConfig({ order: ['トマト'], items: { it_00000000000000aa: { name: 'トマト', price: 120 } } })
    expect('items' in out).toBe(false)
  })
})
