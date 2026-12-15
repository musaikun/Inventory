// 書き出す（User決定 2026-10-17）。種類 → いつ・何回分 → 形式 → 書き出す
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const downloadSheets = vi.fn(async () => {})
let money = true
let report = true
const loadExportFromD1 = vi.fn(async () => [])
let seal = null
vi.mock('../composables/useStore.js', () => ({ loadExportFromD1: (...a) => loadExportFromD1(...a), loadLatestSealFromD1: async () => seal }))
vi.mock('../utils/exportFile.js', () => ({ downloadSheets: (...a) => downloadSheets(...a) }))
vi.mock('../composables/useAuth.js', () => ({ can: p => (p === 'money' ? money : p === 'report' ? report : true) }))
vi.mock('../composables/useBusy.js', () => ({ runBusy: async (_l, fn) => fn() }))
const SNAPS = [
  { date: '2026-10-31', sessionId: 's3', items: [{ item: 'キャベツ', qty: 14 }, { item: '玉ねぎ', qty: null }], totalValue: 2520 },
  { date: '2026-09-30', sessionId: 's2', items: [{ item: 'キャベツ', qty: 9 }], totalValue: 1620 },
  { date: '2026-08-31', sessionId: 's1', items: [{ item: 'キャベツ', qty: 12 }], totalValue: 2160 },
]
vi.mock('../composables/useHistory.js', () => ({ useHistory: () => ({ getSnapshots: () => SNAPS }) }))
vi.mock('../composables/useOrders.js', () => ({ useOrders: () => ({ getOrders: () => [] }) }))
vi.mock('../composables/useMovements.js', () => ({ useMovements: () => ({ getMovements: () => [] }) }))
vi.mock('../composables/useConfig.js', () => ({ useConfig: () => ({ config: {
  order: ['キャベツ', '玉ねぎ', '豚バラ'], units: {}, prices: { キャベツ: 180 }, categories: {}, codes: {}, categoryCodes: {},
  prevMonths: {}, lotSizes: {}, reorderPoints: {}, dictionary: {}, tagsA: {}, tagsB: {}, axisNames: ['', ''], hiddenItems: ['豚バラ'],
} }) }))

let app = null, host = null, sheet = null
const tick = async () => { for (let i = 0; i < 6; i++) await nextTick() }
const click = async el => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const btn = label => [...host.querySelectorAll('button')].find(b => b.textContent.includes(label))
async function mount() {
  const { default: C } = await import('./ExportSheet.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(C, { ref: r => { sheet = r } }) }); app.mount(host); await tick()
}
beforeEach(() => { money = true; report = true; seal = null; downloadSheets.mockClear(); loadExportFromD1.mockReset(); loadExportFromD1.mockResolvedValue([]); localStorage.clear() })
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null })

describe('書き出す', () => {
  it('品目: 非表示は選んだときだけ。Excel が既定', async () => {
    await mount()
    await click(btn('品目'))
    expect(btn('書き出す').textContent).toContain('2品目（非表示の1品目は入れない）')
    await click(host.querySelector('.ex-sw[aria-label="非表示の品目も入れる"]'))
    await click(btn('書き出す'))
    const [sheets, format, base] = downloadSheets.mock.calls[0]
    expect(format).toBe('xlsx')
    expect(base).toMatch(/^品目_/)
    expect(sheets[0].rows.map(r => r[0])).toEqual(['品目名', 'キャベツ', '玉ねぎ', '豚バラ'])
  })

  it('棚卸結果: 直近3回 → 並べ方を選べる。形式は前に選んだものを覚える', async () => {
    await mount()
    await click(btn('棚卸結果'))
    expect(btn('書き出す').textContent).toContain('10/31 の1回分')
    expect(host.textContent).not.toContain('並べ方')
    await click(btn('直近3回'))
    expect(btn('書き出す').textContent).toContain('3回分（8/31〜10/31）')
    await click(btn('CSV'))
    await click(btn('1回ずつ'))
    await click(btn('書き出す'))
    const [sheets, format, base] = downloadSheets.mock.calls[0]
    expect(format).toBe('csv')
    expect(sheets.map(s => s.name)).toEqual(['2026-08-31', '2026-09-30', '2026-10-31'])
    expect(base).toBe('棚卸結果_2026-08-31〜2026-10-31')
    expect(localStorage.getItem('tanaoro_export_format')).toBe('csv')
  })

  it('金額を見る権限が無い人には、金額の切り替えを出さず金額なしで出す', async () => {
    money = false
    await mount()
    await click(btn('棚卸結果'))
    expect(host.querySelector('.ex-sw[aria-label="金額を入れる"]')).toBeNull()
    await click(btn('書き出す'))
    expect(downloadSheets.mock.calls[0][0][0].rows[0]).not.toContain('単価')
  })

  it('発注の記録: 期間に何も無ければ書き出せない', async () => {
    await mount()
    await click(btn('発注の記録'))
    expect(btn('書き出す').disabled).toBe(true)
  })

  it('記録（RET-001）: やること・チェック表・変更の記録をサーバーから期間で読んで書き出す', async () => {
    loadExportFromD1.mockResolvedValue([{ checklistId: 'c1', name: '冷蔵庫の温度', date: '2026-12-01', slot: '10:00',
      lines: [{ text: '5℃以下', state: 'done', by: '山田', at: '', reason: '' }, { text: '霜', state: '', by: '', at: '', reason: '' }] }])
    await mount()
    await click(btn('チェック表の記録'))
    await click(btn('すべて'))
    expect(btn('書き出す').textContent).toContain('すべての期間')
    await click(btn('書き出す'))
    expect(loadExportFromD1).toHaveBeenCalledWith('checklists', { from: '', to: '' })
    const [sheets, , base] = downloadSheets.mock.calls[0]
    expect(base).toBe('チェック表の記録_すべて')
    expect(sheets[0].rows).toEqual([
      ['日付', '回', 'チェック表', '項目', '結果', '理由', 'した人', '時刻'],
      ['2026-12-01', '10:00', '冷蔵庫の温度', '5℃以下', '済み', '', '山田', ''],
      ['2026-12-01', '10:00', '冷蔵庫の温度', '霜', '未', '', '', ''],
    ])
  })

  it('記録: 最後に記録の封の指紋を入れる（REC-001）', async () => {
    seal = { n: 3, upto_seq: 120, at: '2026-12-03T05:00:00.000Z', hash: 'ab'.repeat(32) }
    loadExportFromD1.mockResolvedValue([{ seq: 1, at: '', by: '山田', target: 'task', action: 'edit', changes: {} }])
    await mount()
    await click(btn('変更の記録'))
    await click(btn('書き出す'))
    const rows = downloadSheets.mock.calls[0][0][0].rows
    expect(rows.at(-2)).toEqual([])
    expect(rows.at(-1)).toEqual(['記録の封', '3番', '記録 120 まで', '2026-12-03T05:00:00.000Z', 'ab'.repeat(32)])
  })

  it('棚卸結果: Excel は最後の別シートに封、CSV は表を崩さないので付けない（REC-001）', async () => {
    seal = { n: 4, upto_seq: 130, at: '2026-12-04T01:00:00.000Z', hash: 'cd'.repeat(32) }
    await mount()
    await click(btn('棚卸結果'))
    await click(btn('Excel'))
    await click(btn('書き出す'))
    const sheets = downloadSheets.mock.calls[0][0]
    expect(sheets[0].name).toBe('2026-10-31')
    expect(sheets.at(-1).name).toBe('記録の封')
    expect(sheets.at(-1).rows[1]).toEqual(['記録の封', '4番', '記録 130 まで', '2026-12-04T01:00:00.000Z', 'cd'.repeat(32)])
    await click(btn('CSV'))
    await click(btn('書き出す'))
    expect(downloadSheets.mock.calls[1][0].map(x => x.name)).not.toContain('記録の封')
  })

  it('記録: 期間に無ければ知らせてファイルを作らない。権限が無ければ種類を出さない', async () => {
    await mount()
    await click(btn('やること'))
    await click(btn('書き出す'))
    expect(downloadSheets).not.toHaveBeenCalled()
    expect(host.textContent).toContain('この期間の記録はありません')
    app.unmount(); host.remove()
    report = false
    await mount()
    expect(btn('変更の記録')).toBeUndefined()
  })
})
