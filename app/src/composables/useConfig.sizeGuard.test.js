// 取り込んだ後が保存できる量を超えるなら、品目を書き換えずに止める（CAP-001 段1）。
// 上限を小さく差し替えて、千行ほどの CSV で確かめる。実際の上限（1.5MB）を超える 30,000 行の CSV を
// 作っていた版は1回 12 秒かかり、CI の 5 秒の制限に掛かって本番の deploy を何度も止めた（D-069）。
// 上限の値そのものと測り方は useConfig.size.test.js の configUsage で確かめている。
import { describe, it, expect, beforeEach, vi } from 'vitest'

const SMALL_LIMIT_BYTES = 50_000

vi.mock('../utils/configSize.js', async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    configUsage: (cfg, opt) => {
      const u = real.configUsage(cfg, opt)
      const ratio = u.bytes / SMALL_LIMIT_BYTES
      return { ...u, ratio, warn: ratio >= real.CONFIG_WARN_RATIO, over: ratio > 1 }
    },
  }
})

const { useConfig } = await import('./useConfig.js')
const cfg = useConfig()
const name = i => `国産キャベツ（業務用・大玉）産地直送品番号${i}`
const csvOf = n => ['品目名,単位', ...[...Array(n)].map((_, i) => `${name(i)},kg`)].join('\n')

describe('取込の大きさの上限', () => {
  beforeEach(() => { localStorage.clear(); cfg.config.order = []; cfg.config.units = {} })

  it('取り込んだ後が保存できる量を超えるなら、品目を書き換えずに止める', () => {
    cfg.config.order = ['トマト']
    let err
    try { cfg.loadFromCSV(csvOf(1500)) } catch (e) { err = e }
    expect(err?.code).toBe('config_too_large')
    expect(cfg.config.order).toEqual(['トマト'])
  })

  it('上限に収まる取込はそのまま入る（差し替えた上限が何でも止めているのではない）', () => {
    cfg.config.order = ['トマト']
    cfg.loadFromCSV(csvOf(10))
    expect(cfg.config.order).toContain(name(9))
  })
})
