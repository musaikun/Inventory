// 品目の設定の大きさ（CAP-001 段1）。保存できる量に近づいたら知らせ、超える取込は書き換える前に止める
import { describe, it, expect, beforeEach } from 'vitest'
import { useConfig } from './useConfig.js'
import { CONFIG_LIMIT_BYTES, configUsage } from '../utils/configSize.js'

const cfg = useConfig()
const name = i => `国産キャベツ（業務用・大玉）産地直送品番号${i}`

describe('configUsage', () => {
  it('UTF-8 のバイト数で測り、7割で知らせ、上限を超えたら over', () => {
    expect(configUsage({ a: 'あ' }).bytes).toBe(new TextEncoder().encode('{"a":"あ"}').length)
    const at = n => configUsage({ s: 'x'.repeat(n) })
    expect(at(CONFIG_LIMIT_BYTES * 0.6).warn).toBe(false)
    expect(at(CONFIG_LIMIT_BYTES * 0.75).warn).toBe(true)
    expect(at(CONFIG_LIMIT_BYTES).over).toBe(true)
  })

  it('品目ごとの行へ分けた店では、品目ごとの表は塊でなく全体（3MB）の方で測る', () => {
    const units = Object.fromEntries([...Array(50000)].map((_, i) => ['品目' + i, 'ケース']))
    const cfg = { order: [], units }
    expect(configUsage(cfg).over).toBe(false)
    expect(configUsage(cfg).warn).toBe(true)                 // 塊のまま: 1.5MB の7割超
    expect(configUsage(cfg, { split: true }).warn).toBe(false)   // 分けた後: 全体 3MB の7割未満
  })
})

describe('useConfig の大きさ', () => {
  beforeEach(() => { localStorage.clear(); cfg.config.order = []; cfg.config.units = {} })

  it('保存のたびに測り直す', () => {
    cfg.config.order = [...Array(20000)].map((_, i) => name(i))
    cfg.setOrderSchedules([])   // 保存の経路を通す
    expect(cfg.configSize.value.bytes).toBeGreaterThan(CONFIG_LIMIT_BYTES * 0.7)
    expect(cfg.configSize.value.warn).toBe(true)
    const big = cfg.configSize.value.bytes
    cfg.config.order = []
    cfg.config.itemIds = {}   // 消した品目の ID は記録のために残る（ITEM-001）。ここでは測り直しだけを見る
    cfg.setOrderSchedules([])
    expect(cfg.configSize.value.bytes).toBeLessThan(big / 2)
  })

  it('取り込んだ後が保存できる量を超えるなら、品目を書き換えずに止める', () => {
    cfg.config.order = ['トマト']
    const csv = ['品目名,単位', ...[...Array(30000)].map((_, i) => `${name(i)},kg`)].join('\n')
    let err
    try { cfg.loadFromCSV(csv) } catch (e) { err = e }
    expect(err?.code).toBe('config_too_large')
    expect(cfg.config.order).toEqual(['トマト'])
  })
})
