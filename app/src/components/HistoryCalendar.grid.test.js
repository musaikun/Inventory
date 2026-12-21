// 月のマス（帯・連休の線・今日と選んだ日・取込の日・メモと天気の印・やり残しの説明）と、
// 年をまたぐ月送り・指に合わせたのぞき（REF-001 でマスを子の部品へ移す前に今の動きを留めた）。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createApp, nextTick } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))

let app = null, host = null
const tick = async () => { for (let i = 0; i < 4; i++) await nextTick() }
async function mountCal(props = {}) {
  const { default: HistoryCalendar } = await import('./HistoryCalendar.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp(HistoryCalendar, { sessions: [], ...props }); app.mount(host); await tick()
  return host
}
const cellOf = d => [...host.querySelectorAll('.hc-cell')].find(c => c.querySelector('.hc-day')?.textContent === String(d))
const cls = d => [...cellOf(d).classList].filter(c => c !== 'hc-cell' && c !== 'tappable').sort().join(' ')
const run = d => { const r = cellOf(d).querySelector('.hc-run'); return r ? [...r.classList].filter(c => c !== 'hc-run').sort().join(' ') || 'mid' : null }
const click = async el => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const month = () => host.querySelector('.hc-month').textContent
const next = () => click(host.querySelector('[aria-label="次の月"]'))
const prev = () => click(host.querySelector('[aria-label="前の月"]'))
const stockDays = () => [...host.querySelectorAll('.hc-cell')].filter(c => c.querySelector('.dot-stock')).map(c => c.querySelector('.hc-day').textContent)

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 8, 20, 10)) })   // 2026-09-20（日）
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; vi.useRealTimers(); vi.resetModules(); localStorage.clear() })

describe('マスの帯と連休の線', () => {
  it('連休は帯と下線。端と週の行端で丸める。2連休の週末には何も付けない', async () => {
    await mountCal()
    expect(cls(19)).toBe('band-long')
    expect(cls(21)).toBe('band-holiday')
    expect(cls(10)).toBe('')
    expect([19, 20, 21, 22, 23].map(run)).toEqual(['capL capR', 'capL', 'mid', 'mid', 'capR'])
    expect([5, 6, 24].map(run)).toEqual([null, null, null])
    expect(cellOf(21).querySelector('.hc-day').classList.contains('hol')).toBe(true)
    expect(cellOf(19).querySelector('.hc-day').classList.contains('hol')).toBe(false)
    expect(cellOf(21).querySelector('.hc-run').title).toBe('5連休')
  })

  it('お盆・年末年始は長期休暇より強く、長期休暇だけの日は薄い帯', async () => {
    await mountCal()
    await prev()
    expect(cls(14)).toBe('band-span')
    expect(cls(3)).toBe('band-season')
    await next(); await next(); await next(); await next()
    expect(month()).toBe('2026年12月')
    expect(cls(31)).toBe('band-span')
  })
})

describe('年をまたぐ月送り', () => {
  it('12月の次は翌年1月、1月の前は前年12月。のぞきの月の名も回る', async () => {
    await mountCal()
    for (let i = 0; i < 4; i++) await next()
    expect(month()).toBe('2027年1月')
    expect(host.querySelector('.hc-peek.top').getAttribute('aria-label')).toBe('前の月（12月）')
    expect(host.querySelector('.hc-peek.bottom').getAttribute('aria-label')).toBe('次の月（2月）')
    await prev()
    expect(month()).toBe('2026年12月')
    expect(host.querySelector('.hc-peek.bottom').getAttribute('aria-label')).toBe('次の月（1月）')
    expect(host.querySelector('.hc-weeks').classList.contains('anim-prev')).toBe(true)
    await next()
    expect(host.querySelector('.hc-weeks').classList.contains('anim-next')).toBe(true)
  })
})

describe('今日と選んだ日', () => {
  it('はじめは今日を選んでいる。別の日を押すとその日に移り、今日の枠は残る', async () => {
    await mountCal()
    expect(cls(20)).toBe('band-long selected today')
    await click(cellOf(10))
    expect(cls(10)).toBe('selected')
    expect(cls(20)).toBe('band-long today')
  })
})

describe('棚卸が載る日', () => {
  it('取込は実施日（startedAt）へ。印は取込の番号でも端末の取込スナップショットでも判る。ふつうは終えた日', async () => {
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify({
      snapImp: { date: '2026-09-04', sessionId: 'snapImp', source: 'import', items: [], savedAt: '2026-09-18T03:00:00Z' },
    }))
    await mountCal({ sessions: [
      { id: 'batch', importBatchId: 'b1', startedAt: '2026-09-03T00:00:00.000Z', endedAt: '2026-09-19T03:00:00Z' },
      { id: 'snapImp', startedAt: '2026-09-04T00:00:00.000Z', endedAt: '2026-09-18T03:00:00Z' },
      { id: 'late', startedAt: '2026-09-07T08:00:00Z', endedAt: '2026-09-08T01:00:00Z' },
      { id: 'open', startedAt: '2026-09-09T05:00:00Z' },
    ] })
    expect(stockDays()).toEqual(['3', '4', '8', '9'])
  })
})

describe('マスの印', () => {
  it('メモと天気はその日だけ。やることの説明は過ぎた日の残りに「やり残し」を書く', async () => {
    localStorage.setItem(STORAGE_KEYS.dayNotes, JSON.stringify({ '2026-09-15': { text: '貸切', tags: [] } }))
    const T = await import('../composables/useTasks.js')
    T.addTask('2026-09-10', '霜取り')
    T.addTask('2026-09-25', '掃除')
    await mountCal({ weather: { '2026-09-15': { icon: 'sun', label: '晴れ' } } })
    expect(cellOf(15).querySelector('.hc-note-mark')).not.toBeNull()
    expect(cellOf(16).querySelector('.hc-note-mark')).toBeNull()
    expect(cellOf(15).querySelector('.hc-wx')).not.toBeNull()
    expect(cellOf(16).querySelector('.hc-wx')).toBeNull()
    expect(cellOf(10).querySelector('.hc-task-mark').title).toBe('やること 1件（残り1・やり残し）')
    expect(cellOf(25).querySelector('.hc-task-mark').title).toBe('やること 1件（残り1）')
  })
})

describe('指に合わせたのぞき', () => {
  function touch(type, y) {
    const ev = new Event(type, { bubbles: true })
    ev.changedTouches = [{ clientX: 200, clientY: y }]
    return ev
  }
  it('引いた側の月が濃くなり、送らずに離すと元へ戻る', async () => {
    await mountCal()
    const cal = host.querySelector('.hc-cal')
    const peek = side => host.querySelector(`.hc-peek.${side}`).style.getPropertyValue('--peek')
    cal.dispatchEvent(touch('touchstart', 300))
    cal.dispatchEvent(touch('touchmove', 330)); await tick()
    expect([peek('top'), peek('bottom')]).toEqual(['0.5', '0'])
    expect(host.querySelector('.hc-weeks').style.transform).toBe('translateY(18px)')
    cal.dispatchEvent(touch('touchend', 330)); await tick()
    expect(month()).toBe('2026年9月')
    expect(host.querySelector('.hc-weeks').style.transform).toBe('')
    expect([peek('top'), peek('bottom')]).toEqual(['0', '0'])
    cal.dispatchEvent(touch('touchstart', 300))
    cal.dispatchEvent(touch('touchmove', 210)); await tick()
    expect([peek('top'), peek('bottom')]).toEqual(['0', '1'])
  })
})
