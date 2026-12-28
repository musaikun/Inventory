// 一覧の行の中身（品目数・取込日・金額・並び順・月見出し）と、切り替えの出し方
// （REF-001 で一覧を子の部品へ移す前に今の動きを留めた）。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createApp, nextTick } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { seen } from '../test-stubs/seen.js'

vi.mock('../utils/api.js', () => ({
  HTTP_BASE: 'https://worker.test',
  apiFetch: vi.fn(async () => ({})),
  setAuthInvalidatedHandler: vi.fn(),
}))
const money = vi.hoisted(() => ({ v: null }))
vi.mock('../composables/useAuth.js', async (orig) => {
  const { ref: r } = await import('vue')
  money.v ??= r(true)
  return { ...(await orig()), canSeeMoney: money.v }
})

const NOW = new Date(2026, 8, 20, 10, 0, 0)

let app = null
let host = null
async function mountCal(props = {}) {
  const { default: HistoryCalendar } = await import('./HistoryCalendar.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(HistoryCalendar, { sessions: [], ...props })
  app.mount(host)
  for (let i = 0; i < 4; i++) await nextTick()
  return host
}
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await nextTick(); await nextTick() }
const btn = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(label))
const rows = () => [...host.querySelectorAll('.hc-list > *')].map(r => r.className + '|' + (r.children.length ? [...r.children].map(c => seen(c)).join(' ') : r.textContent))
const kind = label => [...host.querySelectorAll('.hc-kind')].find(b => b.textContent.includes(label))

function seed() {
  localStorage.setItem(STORAGE_KEYS.config, JSON.stringify({ order: ['牛肉', '玉ねぎ'], prices: { 牛肉: 500, 玉ねぎ: 0, 豚肉: 333 } }))
  localStorage.setItem(STORAGE_KEYS.history, JSON.stringify({
    s1: { date: '2026-09-10', sessionId: 's1', totalValue: 1500, savedAt: '2026-09-10T09:00:00Z',
      items: [{ item: '牛肉', qty: 3, unitPrice: 500 }, { item: '玉ねぎ', qty: 1 }, { item: '豚肉', qty: null }] },
    imp: { date: '2026-09-03', sessionId: 'imp', source: 'import', totalValue: 800, savedAt: '2026-09-19T03:00:00Z',
      items: [{ item: '牛肉', qty: 2, unitPrice: 400 }] },
  }))
  localStorage.setItem(STORAGE_KEYS.orders, JSON.stringify([
    { id: 'o1', date: '2026-09-10', supplier: '肉屋', lines: [{ item: '牛肉', qty: 2.4, unit: 'kg' }, { item: '玉ねぎ', qty: 1 }, { item: '豚肉', qty: 0.5 }] },
    { id: 'o2', date: '2026-08-30', lines: [{ item: '玉ねぎ', qty: 1 }] },
  ]))
  localStorage.setItem(STORAGE_KEYS.movements, JSON.stringify([
    { id: 'm1', date: '2026-09-10', type: 'in', note: '返品', lines: [{ item: '牛肉', qty: 1 }] },
    { id: 'm2', date: '2026-09-10', type: 'out', lines: [{ item: '牛肉', qty: 1 }, { item: '玉ねぎ', qty: 3 }] },
  ]))
  localStorage.setItem(STORAGE_KEYS.dayNotes, JSON.stringify({ '2026-09-10': { text: '貸切', tags: [] }, '2026-08-01': { text: '', tags: ['x'] } }))
  return [
    { id: 's1', status: 'completed', type: 'stock', startedAt: '2026-09-10T08:00:00Z', endedAt: '2026-09-10T09:00:00Z' },
    { id: 'imp', status: 'completed', type: 'stock', importBatchId: 'b1', startedAt: '2026-09-03T00:00:00.000Z', endedAt: '2026-09-19T03:00:00Z' },
    { id: 'old', status: 'completed', type: 'stock', itemCount: 7, startedAt: '2026-08-20T08:00:00Z', endedAt: '2026-08-20T09:00:00Z' },
  ]
}

beforeEach(() => {
  localStorage.clear()
  if (money.v) money.v.value = true
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  if (app)  { app.unmount(); app = null }
  if (host) { host.remove();  host = null }
  vi.useRealTimers()
  vi.resetModules()
})

describe('一覧の行', () => {
  it('新しい日から、同じ日は 棚卸→発注→入庫→出庫→メモ の順。月ごとに見出しを挟む', async () => {
    const root = await mountCal({ sessions: seed() })
    await click(btn('一覧'))
    expect(root.querySelector('.hc-mode-btn.on').textContent).toBe('一覧')
    expect(rows()).toEqual([
      'hc-list-month|2026年9月',
      'hc-list-row|9/10（木） 棚卸 2品目 ¥1,500 [right]',
      'hc-list-row|9/10（木） 発注 肉屋・3品目 ¥1,367 [right]',
      'hc-list-row|9/10（木） 入庫 1品目・返品 ¥500 [right]',
      'hc-list-row|9/10（木） 出庫 2品目 ¥500 [right]',
      'hc-list-row|9/10（木） [note] メモ 貸切 [right]',
      'hc-list-row|9/3（木） 棚卸 1品目・9/19に取込 ¥800 [right]',
      'hc-list-month|2026年8月',
      'hc-list-row|8/30（日） 発注 1品目 [right]',
      'hc-list-row|8/20（木） 棚卸 7品目 [right]',
      'hc-list-row|8/1（土） [note] メモ メモ [right]',
    ])
  })

  it('業務で絞ると、その種類だけ。「すべて」で戻る', async () => {
    await mountCal({ sessions: seed() })
    await click(btn('一覧'))
    await click(kind('棚卸'))
    expect(kind('棚卸').classList.contains('on')).toBe(true)
    expect(rows().filter(r => r.startsWith('hc-list-row')).map(r => r.split(' ')[1])).toEqual(['棚卸', '棚卸', '棚卸'])
    await click(kind('発注'))
    expect(rows().filter(r => r.startsWith('hc-list-row')).length).toBe(2)
    await click(kind('入庫'))
    expect(rows()).toEqual(['hc-list-month|2026年9月', 'hc-list-row|9/10（木） 入庫 1品目・返品 ¥500 [right]'])
    await click(kind('すべて'))
    expect(rows().length).toBe(11)
  })

  it('記録が無ければ「記録はありません」。種類の点は棚卸・発注・入庫・出庫だけ', async () => {
    const root = await mountCal()
    await click(btn('一覧'))
    expect(root.querySelector('.hc-empty').textContent).toBe('記録はありません')
    expect([...root.querySelectorAll('.hc-kind')].map(b => b.querySelector('.dot')?.className ?? '-'))
      .toEqual(['-', 'dot dot-stock', 'dot dot-order', 'dot dot-in', 'dot dot-out', '-'])
  })

  it('金額を見られない人には金額を出さない', async () => {
    await mountCal({ sessions: seed() })
    money.v.value = false
    await click(btn('一覧'))
    expect(host.querySelector('.hc-list-amt')).toBeNull()
    expect(host.querySelector('.hc-list-row').textContent).toContain('2品目')
  })

  it('カレンダーへ戻せる。calendarOnly では切り替えを出さない', async () => {
    const root = await mountCal({ sessions: seed() })
    await click(btn('一覧'))
    await click(btn('カレンダー'))
    expect(root.querySelector('.hc-cal')).not.toBeNull()
    expect(root.querySelector('.hc-list')).toBeNull()
    app.unmount(); host.remove()
    await mountCal({ calendarOnly: true })
    expect(host.querySelector('.hc-mode')).toBeNull()
    expect(host.querySelector('.hc-cal')).not.toBeNull()
  })
})
