// 棚卸の詳細画面の、テストの無かった所:
//   ・続きから再開できる期間（3日・新しい棚卸の完了・恒久ロック）
//   ・共有パネルの各ボタン（コピー・端末の共有・LINE・メール）
//   ・品目一覧／参加者別／変更履歴の3枚を払って移る（無い面は飛ばす）・引いている間のずれ
//   ・参加者別の所要時間の書き方
//   ・CSV のダウンロード
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

let app = null
let host = null
let ev

const DAY = 86400_000
const T = 1_700_000_000_000
const log = (id, item, by, byId, at) => ({
  id, ingredient: item, action: 'new', delta: 0, totalQty: 1, unit: '個', enteredBy: by, enteredById: byId, timestamp: at,
})
function snap(over = {}) {
  return {
    date: '2026-08-09',
    savedAt: new Date(Date.now() - 60_000).toISOString(),
    sessionId: 'sess-now',
    items: [
      { item: 'トマト', qty: 8, unit: '個', unitPrice: 100, subtotal: 800, code: '', flagged: false, category: null },
      { item: 'レタス', qty: 5, unit: '個', unitPrice: 100, subtotal: 500, code: '', flagged: false, category: null },
    ],
    totalValue: 1300,
    entryLog: ['トマト', 'レタス'],
    participants: null,
    flaggedItems: [],
    auditLog: [log('1', 'トマト', '端末A', 'dev-a', T), log('2', 'レタス', '端末B', 'dev-b', T + 60_000)],
    activeMs: 60_000,
    axisNames: ['', ''],
    ...over,
  }
}

async function mount(props = {}) {
  const { default: Page } = await import('./SessionDetailPage.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  ev = { back: 0, reopen: 0 }
  app = createApp({
    render: () => h(Page, {
      snapshot: snap(), isHost: true, shopCode: 'ABCDEF', canReopen: true, ...props,
      onBack: () => { ev.back++ },
      onReopen: () => { ev.reopen++ },
    }),
  })
  app.mount(host)
  for (let i = 0; i < 4; i++) await nextTick()
}
const $ = s => host.querySelector(s)
const tab = label => [...host.querySelectorAll('.tab-btn')].find(b => b.textContent.includes(label))
const active = () => $('.tab-btn.active')?.textContent.trim()
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); for (let i = 0; i < 3; i++) await nextTick() }
function touch(type, x) { const e = new Event(type, { bubbles: true }); e.changedTouches = [{ clientX: x, clientY: 100 }]; return e }
async function swipe(dx) {
  const el = $('.tab-panels-wrapper')
  el.dispatchEvent(touch('touchstart', 200)); el.dispatchEvent(touch('touchmove', 200 + dx / 2)); el.dispatchEvent(touch('touchend', 200 + dx))
  for (let i = 0; i < 3; i++) await nextTick()
}
async function drag(dx) {
  const el = $('.tab-panels-wrapper')
  el.dispatchEvent(touch('touchstart', 200)); el.dispatchEvent(touch('touchmove', 200 + dx))
  await nextTick()
  return $('.tab-panels-track').style.transform
}
function saveHistory(...snaps) {
  localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(Object.fromEntries(snaps.map(s => [s.sessionId, s]))))
}

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
})
afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('続きから再開できる期間', () => {
  const reopenBtn = () => $('.correction-badge')

  it('保存から3日以内は再開でき、残りの日数を出す。押すと再開を伝える', async () => {
    await mount({ snapshot: snap({ savedAt: new Date(Date.now() - DAY - 1000).toISOString() }) })
    expect(reopenBtn().textContent).toContain('あと2日')
    expect($('.lock-badge')).toBeNull()
    await click(reopenBtn())
    expect(ev.reopen).toBe(1)
  })

  it('残りが1日を切っても「あと1日」と切り上げる', async () => {
    await mount({ snapshot: snap({ savedAt: new Date(Date.now() - 3 * DAY + 3600_000).toISOString() }) })
    expect(reopenBtn().textContent).toContain('あと1日')
  })

  it('3日を過ぎたら確定', async () => {
    await mount({ snapshot: snap({ savedAt: new Date(Date.now() - 3 * DAY - 1000).toISOString() }) })
    expect(reopenBtn()).toBeNull()
    expect($('.lock-badge').textContent).toContain('確定')
  })

  it('恒久ロックなら3日以内でも確定', async () => {
    await mount({ snapshot: snap({ locked: true }) })
    expect(reopenBtn()).toBeNull()
  })

  it('あとから別の棚卸が完了していたら確定', async () => {
    const now = snap()
    saveHistory(now, snap({ sessionId: 'sess-next', savedAt: new Date().toISOString() }))
    await mount({ snapshot: now })
    expect(reopenBtn()).toBeNull()
  })

  it('同じ棚卸の記録は「あとの棚卸」に数えない', async () => {
    const now = snap()
    saveHistory({ ...now, savedAt: new Date().toISOString() })
    await mount({ snapshot: now })
    expect(reopenBtn()).toBeTruthy()
  })

  it('前の棚卸は「あとの棚卸」に数えない', async () => {
    const now = snap()
    saveHistory(now, snap({ sessionId: 'sess-prev', savedAt: new Date(Date.now() - DAY).toISOString() }))
    await mount({ snapshot: now })
    expect(reopenBtn()).toBeTruthy()
  })

  it('再開できない人には出さない', async () => {
    await mount({ canReopen: false })
    expect(reopenBtn()).toBeNull()
    expect($('.lock-badge')).toBeTruthy()
  })

  it('戻るを伝える', async () => {
    await mount()
    await click($('.btn-back'))
    expect(ev.back).toBe(1)
  })
})

describe('共有パネルのボタン', () => {
  async function openShare() {
    await mount()
    await click([...host.querySelectorAll('.btn-icon')].find(b => b.title === '結果を共有'))
  }

  it('URLをコピーすると印が変わり、しばらくすると戻る', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await openShare()
    const before = $('.share-url-copy').innerHTML
    vi.useFakeTimers()
    const url = $('.share-url-text').textContent
    await click($('.share-url-row'))
    expect(writeText).toHaveBeenCalledWith(url)
    const copied = $('.share-url-copy').innerHTML
    expect(copied).not.toBe(before)
    vi.advanceTimersByTime(1499)
    await nextTick()
    expect($('.share-url-copy').innerHTML).toBe(copied)
    vi.advanceTimersByTime(1)
    await nextTick()
    expect($('.share-url-copy').innerHTML).toBe(before)
  })

  it('端末の共有があれば出し、題・本文・URLを渡す', async () => {
    const share = vi.fn(async () => {})
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    await openShare()
    const btn = [...host.querySelectorAll('.share-btn')].find(b => b.textContent.includes('共有'))
    await click(btn)
    expect(share).toHaveBeenCalledTimes(1)
    const arg = share.mock.calls[0][0]
    expect(arg.title).toBe('棚卸結果')
    expect(arg.url).toBe($('.share-url-text').textContent)
    expect(arg.text).toBeTruthy()
    delete navigator.share
  })

  it('端末の共有が無ければ出さない', async () => {
    await openShare()
    const labels = [...host.querySelectorAll('.share-btn')].map(b => b.textContent.trim())
    expect(labels).toEqual(['LINE', 'メール'])
  })

  it('LINE は本文とURLを1つの文にして開く', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    await openShare()
    await click([...host.querySelectorAll('.share-btn')].find(b => b.textContent.includes('LINE')))
    expect(open).toHaveBeenCalledTimes(1)
    const [href, target, feat] = open.mock.calls[0]
    expect(href.startsWith('https://line.me/R/msg/text/?')).toBe(true)
    expect(decodeURIComponent(href.split('?')[1])).toContain($('.share-url-text').textContent)
    expect(target).toBe('_blank')
    expect(feat).toBe('noopener')
  })
})

describe('3枚のパネルを払って移る', () => {
  it('品目一覧 → 参加者別 → 変更履歴 → 参加者別 → 品目一覧', async () => {
    await mount({ isHost: false })
    await swipe(-90); expect(active()).toBe('参加者別 (2)')
    await swipe(-90); expect(active()).toBe('変更履歴 (2)')
    await swipe(-90); expect(active()).toBe('変更履歴 (2)')
    await swipe(90);  expect(active()).toBe('参加者別 (2)')
    await swipe(90);  expect(active()).toBe('品目一覧')
    await swipe(90);  expect(active()).toBe('品目一覧')
  })

  it('選んだ面へ帯を動かす', async () => {
    await mount()
    expect($('.tab-panels-track').style.transform).toBe('translateX(0%)')
    await click(tab('変更履歴'))
    expect($('.tab-panels-track').style.transform).toMatch(/^translateX\(-66\.66/)
  })

  it('参加者が居なければ、品目一覧から変更履歴へ飛び、戻りも品目一覧へ', async () => {
    // 参加者が数えられない形: 変更履歴は残るが、操作した人が無い
    const { participantStats } = await import('../services/participantStats.js')
    const s = snap({ auditLog: [{ id: 'x', ingredient: 'トマト', action: 'note', timestamp: T }] })
    expect(participantStats(s)).toEqual([])
    await mount({ snapshot: s, isHost: false })
    await swipe(-90); expect(active()).toMatch(/^変更履歴/)
    await swipe(90);  expect(active()).toBe('品目一覧')
  })

  it('変更履歴が無ければ、品目一覧から先へは行かない', async () => {
    await mount({ snapshot: snap({ auditLog: [] }), isHost: false })
    await swipe(-90)
    expect(active()).toBe('品目一覧')
  })

  it('引いている間は指についてずれ、端では動かない', async () => {
    await mount({ isHost: false })
    expect(await drag(-40)).toBe('translateX(calc(0% + -40px))')
    $('.tab-panels-wrapper').dispatchEvent(touch('touchend', 160)); await nextTick()
    expect($('.tab-panels-track').style.transform).toBe('translateX(0%)')
    expect(await drag(40)).toBe('translateX(0%)')
    $('.tab-panels-wrapper').dispatchEvent(touch('touchcancel', 240)); await nextTick()
    await click(tab('変更履歴'))
    expect(await drag(-40)).toMatch(/^translateX\(-66\.66[0-9]*%\)$/)
  })
})

describe('参加者別の所要時間', () => {
  // 所要時間は、その人の最初と最後の操作の間
  async function durationOf(ms) {
    const s = snap({ auditLog: [log('1', 'トマト', '端末A', 'dev-a', T), log('2', 'レタス', '端末A', 'dev-a', T + ms)] })
    await mount({ snapshot: s })
    await click(tab('参加者別'))
    const chips = [...host.querySelectorAll('.pmeta-chip')].map(c => c.textContent.trim())
    app.unmount(); host.remove(); app = null
    vi.resetModules()
    return chips
  }
  it('分・時間・時間と分。1分未満は1分', async () => {
    expect(await durationOf(20_000)).toContain('1分')
    expect(await durationOf(5 * 60_000)).toContain('5分')
    expect(await durationOf(120 * 60_000)).toContain('2時間')
    expect(await durationOf(125 * 60_000)).toContain('2時間5分')
  })
})

describe('CSV のダウンロード', () => {
  it('BOM 付きの CSV を「棚卸_日付.csv」で落とし、URL を片付ける', async () => {
    const blobs = []
    URL.createObjectURL = vi.fn(b => { blobs.push(b); return 'blob:x' })
    URL.revokeObjectURL = vi.fn()
    const clicks = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { clicks.push([this.download, this.href]) })
    await mount()
    await click([...host.querySelectorAll('.btn-icon')].find(b => b.title === 'CSVダウンロード'))
    expect(clicks).toEqual([['棚卸_2026-08-09.csv', 'blob:x']])
    const bytes = new Uint8Array(await blobs[0].arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(await blobs[0].text()).toContain('トマト')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x')
    expect(host.querySelector('a[download]')).toBeNull()
  })

  it('ゲストには出さない', async () => {
    await mount({ isHost: false })
    expect([...host.querySelectorAll('.btn-icon')].find(b => b.title === 'CSVダウンロード')).toBeUndefined()
  })
})
