// 品目の設定を品目ごとの行へ（CAP-001 段2・migration 0046）。画面・API へは今と同じ形で返し、
// どのモードでも中身を失わない。on で書いた店は、dual に戻すと毎時少しずつ塊へ戻る（古い Worker へ戻せる）
import { describe, it, expect, afterEach } from 'vitest'
import { createD1 } from './d1Harness.js'
import { splitConfig, joinConfig, setConfigSplitMode, NAME_MAPS } from '../src/configStore.js'
import { handleConfigPatch, handleConfigPut, handleConfigGetVersioned, moveConfigSplit } from '../src/storeHandler.js'
import { backfillStoreItemIds } from '../src/itemIdBackfill.js'

const ok = async (prev, next) => next
afterEach(() => setConfigSplitMode('dual'))

function setup() {
  const h = createD1()
  h.sqlite.prepare("INSERT INTO stores (shop_code, created_at, updated_at) VALUES ('S1', '2026-12-03', '2026-12-03')").run()
  const q = (sql, ...a) => h.sqlite.prepare(sql).all(...a)
  return { ...h, q }
}

const sample = () => ({
  order: ['トマト', '塩', '__proto__'],
  units: { トマト: '個', 塩: 'kg', __proto__x: 'g' },
  prices: { トマト: 120, 塩: null },
  tagsA: { トマト: ['冷蔵庫', '棚'] },
  tagsArchiveA: { 消した品目: ['倉庫'] },
  itemIds: { トマト: 'it_0000000000000001', 塩: 'it_0000000000000002', 消した品目: 'it_0000000000000009' },
  packs: { トマト: { inner: { name: '袋', size: 5 } } },
  items: { it_0000000000000001: { name: 'トマト', unit: '個', price: 120 } },
  images: {},
  hiddenItems: ['塩'],
  axisNames: ['場所', ''],
  dictionary: { とまと: ['トマト'] },
  orderSchedules: [{ id: 'a', name: '青果', days: [1], deadline: '10:00' }],
  categories: 'こわれた値',   // 表でない値はそのまま塊に残す
})

describe('splitConfig / joinConfig', () => {
  it('分けて組み立てると元に戻る（品目名が __proto__ でも・空の表・壊れた値も）', () => {
    const cfg = sample()
    cfg.units = JSON.parse('{"トマト":"個","__proto__":"g"}')
    const { rest, rows } = splitConfig(cfg)
    for (const k of NAME_MAPS) if (rest[k] !== undefined && typeof rest[k] === 'object') expect(rest[k]).toEqual({})
    expect(rest.categories).toBe('こわれた値')
    const back = joinConfig(JSON.parse(JSON.stringify(rest)), [...rows.values()].map(r => ({ kind: r.kind, item_key: r.key, data_json: r.json })))
    expect(back).toEqual(cfg)
    expect(Object.prototype.hasOwnProperty.call(back.units, '__proto__')).toBe(true)
    expect(Object.getPrototypeOf(back.units)).toBe(Object.prototype)
  })
})

describe('保存と読み出し', () => {
  for (const mode of ['off', 'dual', 'on']) {
    it(`${mode}: 差分・丸ごとの保存のあとも同じ設定が読める`, async () => {
      setConfigSplitMode(mode)
      const { db, q } = setup()
      expect((await handleConfigPut(db, 'S1', sample())).ok).toBe(true)
      expect((await handleConfigGetVersioned(db, 'S1')).config).toEqual(sample())
      const r = await handleConfigPatch(db, 'S1', { maps: { prices: { 塩: 80, トマト: null }, units: { 新しい品目: '本' } }, lists: { order: { add: [['新しい品目', '塩']], remove: [] } } }, ok)
      expect(r.ok).toBe(true)
      const got = (await handleConfigGetVersioned(db, 'S1')).config
      expect(got).toEqual(r.config)
      expect(got.prices).toEqual({ 塩: 80 })
      expect(got.units.新しい品目).toBe('本')
      const rows = q("SELECT COUNT(*) AS n FROM store_config_items WHERE shop_code = 'S1'")[0].n
      const split = q("SELECT items_split, config_json FROM store_configs WHERE shop_code = 'S1'")[0]
      if (mode === 'off') { expect(rows).toBe(0); expect(split.items_split).toBe(0) }
      if (mode === 'dual') { expect(rows).toBeGreaterThan(0); expect(split.items_split).toBe(0); expect(JSON.parse(split.config_json).units.トマト).toBe('個') }
      if (mode === 'on') { expect(rows).toBeGreaterThan(0); expect(split.items_split).toBe(1); expect(JSON.parse(split.config_json).units).toEqual({}) }
    })
  }

  it('on: 1品目を直したら、その品目の行だけを書き直す', async () => {
    setConfigSplitMode('on')
    const { db, q } = setup()
    await handleConfigPut(db, 'S1', sample())
    const before = new Map(q("SELECT kind, item_key, data_json, rowid FROM store_config_items WHERE shop_code = 'S1'").map(r => [r.kind + r.item_key, r.data_json]))
    await handleConfigPatch(db, 'S1', { maps: { prices: { トマト: 130 } } }, ok)
    const after = new Map(q("SELECT kind, item_key, data_json FROM store_config_items WHERE shop_code = 'S1'").map(r => [r.kind + r.item_key, r.data_json]))
    const changed = [...after].filter(([k, v]) => before.get(k) !== v).map(([k]) => k)
    expect(changed).toEqual(['nトマト'])
  })

  it('on: 塊の大きさの上限は塊だけで測る（品目が多くても保存できる）', async () => {
    setConfigSplitMode('on')
    const { db } = setup()
    const names = [...Array(9000)].map((_, i) => `国産キャベツ（業務用・大玉）産地直送品番号${i}`)
    const units = Object.fromEntries(names.map(n => [n, 'ケース']))
    const codes = Object.fromEntries(names.map((n, i) => [n, 'A' + i]))
    expect((await handleConfigPatch(db, 'S1', { keys: { order: names } }, ok)).ok).toBe(true)
    expect((await handleConfigPatch(db, 'S1', { maps: { units } }, ok)).ok).toBe(true)
    expect((await handleConfigPatch(db, 'S1', { maps: { codes } }, ok)).ok).toBe(true)
    const got = (await handleConfigGetVersioned(db, 'S1')).config
    expect(new TextEncoder().encode(JSON.stringify(got)).length).toBeGreaterThan(1_500_000)
    expect(got.codes[names[8999]]).toBe('A8999')
  })

  it('保存が重なって負けた側は、品目ごとの行も書かない（読み直して重ね直す）', async () => {
    setConfigSplitMode('on')
    const { db, q, sqlite } = setup()
    await handleConfigPut(db, 'S1', sample())
    // 読んだ後・書く前（2回目の batch の直前）に、別の書き手が トマト の単位を変えて版を進める
    const batch = db.batch
    let n = 0
    db.batch = list => {
      if (++n === 2) {
        sqlite.prepare("UPDATE store_config_items SET data_json = json_set(data_json, '$.units', '箱') WHERE shop_code = 'S1' AND kind = 'n' AND item_key = 'トマト'").run()
        sqlite.prepare("UPDATE store_configs SET version = version + 1 WHERE shop_code = 'S1'").run()
      }
      return batch(list)
    }
    const r = await handleConfigPatch(db, 'S1', { maps: { prices: { トマト: 999 } } }, ok)
    db.batch = batch
    expect(r.ok).toBe(true)
    expect(n).toBeGreaterThanOrEqual(4)   // 読む・負ける・読み直す・書く
    const got = (await handleConfigGetVersioned(db, 'S1')).config
    expect(got.units.トマト).toBe('箱')
    expect(got.prices.トマト).toBe(999)
    expect(q("SELECT COUNT(*) AS n FROM store_config_items WHERE shop_code = 'S1' AND kind = 'n' AND item_key = 'トマト'")[0].n).toBe(1)
  })

  it('負けた保存の行の文は何も変えない（版の guard）', async () => {
    setConfigSplitMode('on')
    const { db, q, sqlite } = setup()
    await handleConfigPut(db, 'S1', sample())
    const before = q("SELECT kind, item_key, data_json FROM store_config_items ORDER BY rowid")
    const batch = db.batch
    let n = 0
    db.batch = list => {
      if (++n === 2) sqlite.prepare("UPDATE store_configs SET version = version + 1 WHERE shop_code = 'S1'").run()
      if (n === 2) return batch(list).then(r => { throw Object.assign(new Error('stop'), { r }) })
      return batch(list)
    }
    await handleConfigPatch(db, 'S1', { maps: { prices: { トマト: 1 } }, lists: { order: { add: [], remove: ['塩'] } } }, ok).catch(() => {})
    db.batch = batch
    expect(q("SELECT kind, item_key, data_json FROM store_config_items ORDER BY rowid")).toEqual(before)
  })
})

describe('保存ごとの印（write_id・migration 0048）', () => {
  it('印の列が無い D1（0048 の前）でも、版＋時刻の確かめ方で保存できる', async () => {
    setConfigSplitMode('on')
    const { db, q, sqlite } = setup()
    sqlite.prepare('DROP INDEX idx_store_configs_write_id').run()
    sqlite.prepare('ALTER TABLE store_configs DROP COLUMN write_id').run()
    await handleConfigPut(db, 'S1', sample())
    const r = await handleConfigPatch(db, 'S1', { maps: { units: { トマト: '箱' } } }, ok)
    expect(r.ok).toBe(true)
    expect((await handleConfigGetVersioned(db, 'S1')).config.units.トマト).toBe('箱')
    expect(q("SELECT data_json FROM store_config_items WHERE item_key = 'トマト' AND kind = 'n'")[0].data_json).toContain('箱')
  })
})

describe('毎時の移行と戻し', () => {
  it('on で行へ移し、dual に戻すと塊へ戻す（中身は同じ）', async () => {
    const { db, q } = setup()
    setConfigSplitMode('off')
    await handleConfigPut(db, 'S1', sample())
    setConfigSplitMode('on')
    expect((await moveConfigSplit(db)).moved).toBe(1)
    expect(q("SELECT items_split FROM store_configs")[0].items_split).toBe(1)
    expect((await handleConfigGetVersioned(db, 'S1')).config).toEqual(sample())
    expect((await moveConfigSplit(db)).moved).toBe(0)
    setConfigSplitMode('dual')
    expect((await moveConfigSplit(db)).moved).toBe(1)
    const row = q("SELECT items_split, config_json FROM store_configs")[0]
    expect(row.items_split).toBe(0)
    expect(JSON.parse(row.config_json)).toEqual(sample())   // 古い Worker が塊だけで読める
  })

  it('品目の ID の埋め戻しは、行へ移した店の ID 表も読む', async () => {
    setConfigSplitMode('on')
    const { db, sqlite } = setup()
    await handleConfigPut(db, 'S1', sample())
    sqlite.prepare("INSERT INTO sessions (id, shop_code, started_at) VALUES ('s1', 'S1', '2026-12-01')").run()
    sqlite.prepare("INSERT INTO inventory_lines (session_id, shop_code, taken_at, item_name, qty) VALUES ('s1', 'S1', '2026-12-01', 'トマト', 1)").run()
    await backfillStoreItemIds(db, 'S1')
    expect(sqlite.prepare("SELECT item_id FROM inventory_lines").get().item_id).toBe('it_0000000000000001')
  })
})
