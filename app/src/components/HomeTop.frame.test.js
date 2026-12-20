// ホームの枠（天気・背景の止め方・2画面の位置の記憶・品目整理のシートの行き来）。分ける前に今の動きを留める（REF-001）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useStore.js', async (orig) => ({ ...(await orig()), loadTasksFromD1: vi.fn(async () => []) }))

let app = null, host = null, events = []
const tick = async () => { for (let i = 0; i < 6; i++) await nextTick() }
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const card = label => [...host.querySelectorAll('.ht-sc')].find(b => b.querySelector('b').textContent === label)
const sheet = () => document.body.querySelector('.ht-sh')
const sheetBtn = label => [...document.body.querySelectorAll('.ht-sh button')].find(b => b.textContent.includes(label))
const tab = label => [...host.querySelectorAll('.ht-modes [role="tab"]')].find(b => b.textContent === label)
const bg = () => host.querySelector('.ht-bg')
async function mountTop(props = {}) {
  const { default: HomeTop } = await import('./HomeTop.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeTop, { onGo: k => events.push(k), ...props }) }); app.mount(host); await tick()
}
async function seedAxis(name) {
  const { useConfig } = await import('../composables/useConfig.js')
  const { config, setAxisName } = useConfig()
  config.order = ['キャベツ', 'トマト']
  if (name) { setAxisName(0, name); config.tagsA = { キャベツ: ['冷蔵庫'] } }
}
let visibility = 'visible'
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); vi.resetModules(); events = []
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
})
afterEach(() => {
  app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('上部の天気', () => {
  it('今日の天気があれば最高気温だけ出し、地名・降水は押さえたときの説明に', async () => {
    const { useWeather } = await import('../composables/useWeather.js')
    const { localDateKey } = await import('../utils/localDate.js')
    const { state } = useWeather()
    state.weather = { [localDateKey()]: { tempHi: 21.6, pop: 30, icon: 'sun' } }
    state.loc = { name: '渋谷', lat: 35.6 }
    await mountTop()
    const wx = host.querySelector('.ht-wx')
    expect(wx.textContent).toBe('22°')
    expect(wx.getAttribute('title')).toBe('22° ・ 渋谷 ・ 降水 30%')
  })
  it('気温・降水が無ければ地名だけ、今日の天気が無ければ出さない', async () => {
    const { useWeather } = await import('../composables/useWeather.js')
    const { localDateKey } = await import('../utils/localDate.js')
    const { state } = useWeather()
    state.weather = { [localDateKey()]: { icon: 'cloud' } }
    state.loc = { name: '渋谷' }
    await mountTop()
    expect(host.querySelector('.ht-wx').getAttribute('title')).toBe('渋谷')
    app.unmount(); host.remove()
    state.weather = {}
    await mountTop()
    expect(host.querySelector('.ht-wx')).toBeNull()
  })
})

describe('背景', () => {
  it('上に画面が重なっていれば止める', async () => {
    await mountTop({ covered: true })
    expect(bg().classList.contains('paused')).toBe(true)
  })
  it('アプリが裏にあれば止め、戻れば動かす', async () => {
    await mountTop()
    expect(bg().classList.contains('paused')).toBe(false)
    visibility = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); await tick()
    expect(bg().classList.contains('paused')).toBe(true)
    visibility = 'visible'; document.dispatchEvent(new Event('visibilitychange')); await tick()
    expect(bg().classList.contains('paused')).toBe(false)
  })
  it('裏から戻ったら、さわらない時間を数え直す', async () => {
    vi.useFakeTimers()
    await mountTop()
    vi.advanceTimersByTime(50_000)
    visibility = 'hidden'; document.dispatchEvent(new Event('visibilitychange'))
    visibility = 'visible'; document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(50_000); await tick()
    expect(bg().classList.contains('paused')).toBe(false)
    vi.advanceTimersByTime(10_000); await tick()
    expect(bg().classList.contains('paused')).toBe(true)
  })
  it('1分さわらなければ止め、さわれば動かす（さわってから数え直す）', async () => {
    vi.useFakeTimers()
    await mountTop()
    vi.advanceTimersByTime(59_000); await tick()
    expect(bg().classList.contains('paused')).toBe(false)
    document.dispatchEvent(new Event('pointerdown')); await tick()
    vi.advanceTimersByTime(59_000); await tick()
    expect(bg().classList.contains('paused'), 'さわった時から1分').toBe(false)
    vi.advanceTimersByTime(1_000); await tick()
    expect(bg().classList.contains('paused')).toBe(true)
    document.dispatchEvent(new Event('keydown')); await tick()
    expect(bg().classList.contains('paused')).toBe(false)
  })
  it('閉じたら、さわっても数え直さない（聞き耳を外す）', async () => {
    vi.useFakeTimers()
    await mountTop()
    const spy = vi.spyOn(document, 'removeEventListener')
    app.unmount(); app = null
    const removed = spy.mock.calls.map(c => c[0])
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'visibilitychange']) expect(removed).toContain(ev)
  })
  it('月ごとの背景をやめると、輪はいつもの色でモチーフを出さない', async () => {
    const { STORAGE_KEYS } = await import('../utils/storageKeys.js')
    localStorage.setItem(STORAGE_KEYS.seasonBg, '0')
    const { DEFAULT_RING } = await import('../services/seasonBg.js')
    await mountTop()
    expect([...host.querySelectorAll('.ht-defs stop')].map(s => s.getAttribute('stop-color'))).toEqual(DEFAULT_RING)
    expect(host.querySelector('.ht-mot')).toBeNull()
  })
  it('月ごとの背景は今日の月の色（天気の緯度で南半球も）', async () => {
    const { useWeather } = await import('../composables/useWeather.js')
    useWeather().state.loc = { name: 'シドニー', lat: -33.9 }
    const { ringColors } = await import('../services/seasonBg.js')
    const { localDateKey } = await import('../utils/localDate.js')
    await mountTop()
    expect([...host.querySelectorAll('.ht-defs stop')].map(s => s.getAttribute('stop-color'))).toEqual(ringColors(localDateKey(), -33.9))
  })
})

describe('2画面（本日の状況・メニュー）', () => {
  it('前に開いていたメニューの画面から始める', async () => {
    const { STORAGE_KEYS } = await import('../utils/storageKeys.js')
    localStorage.setItem(STORAGE_KEYS.homePage, '1')
    await mountTop()
    expect(tab('メニュー').getAttribute('aria-selected')).toBe('true')
  })
  it('横に払って止まった画面を覚える。払っている途中はタブの線がついてくる', async () => {
    vi.useFakeTimers()
    const { STORAGE_KEYS } = await import('../utils/storageKeys.js')
    await mountTop()
    expect(tab('本日の状況').getAttribute('aria-selected')).toBe('true')
    const body = host.querySelector('.ht-body')
    Object.defineProperty(body, 'clientWidth', { configurable: true, value: 400 })
    body.scrollLeft = 300
    body.dispatchEvent(new Event('scroll')); await tick()
    expect(tab('メニュー').getAttribute('aria-selected')).toBe('true')
    expect(localStorage.getItem(STORAGE_KEYS.homePage)).toBe('1')
    expect(host.querySelector('.mt-bar').classList.contains('drag')).toBe(true)
    vi.advanceTimersByTime(100); await tick()
    expect(host.querySelector('.mt-bar').classList.contains('drag')).toBe(false)
    body.scrollLeft = 100
    body.dispatchEvent(new Event('scroll')); await tick()
    expect(localStorage.getItem(STORAGE_KEYS.homePage)).toBe('0')
  })
  it('タブを押すとその画面の位置へ動かす', async () => {
    await mountTop()
    const body = host.querySelector('.ht-body')
    Object.defineProperty(body, 'clientWidth', { configurable: true, value: 400 })
    const to = []
    body.scrollTo = o => to.push(o.left)
    await click(tab('メニュー'))
    await click(tab('本日の状況'))
    expect(to).toEqual([400, 0])
  })
})

describe('品目整理のシートの行き来', () => {
  it('導線にするか訊かれて「並び替えのまま」なら、並び替えはそのままで、次からは訊かない', async () => {
    await seedAxis('保管場所')
    await mountTop()
    await click(card('品目整理'))
    await click(sheetBtn('並び替えのまま'))
    const { useConfig } = await import('../composables/useConfig.js')
    expect(useConfig().config.axisNames[0]).toBe('保管場所')
    expect(sheet().textContent).toContain('導線作成')
    await click(document.body.querySelector('.ht-sh [aria-label="閉じる"]'))
    expect(sheet()).toBeNull()
    await click(card('品目整理'))
    expect(sheet().textContent).not.toContain('棚卸で歩く順番ですか')
    expect(sheet().getAttribute('aria-label')).toBe('品目整理')
  })
  it('並びを作成から ‹ で品目整理へ戻る。外を押すと閉じる', async () => {
    await seedAxis(null)
    await mountTop()
    await click(card('品目整理'))
    await click(sheetBtn('並びを作成'))
    expect(sheet().getAttribute('aria-label')).toBe('並びを作成')
    await click(document.body.querySelector('.ht-sh-back'))
    expect(sheet().getAttribute('aria-label')).toBe('品目整理')
    expect(document.body.querySelector('.ht-sh-back')).toBeNull()
    await click(document.body.querySelector('.ht-sh-bg'))
    expect(sheet()).toBeNull()
  })
  it('並びがあれば進み具合を出し、押すとその並びの振り分けへ', async () => {
    await seedAxis('仕入先')
    localStorage.setItem((await import('../utils/storageKeys.js')).STORAGE_KEYS.routeMigrateAsked, '1')
    await mountTop()
    await click(card('品目整理'))
    expect(sheetBtn('並びを作成').textContent).toContain('仕入先 1 / 2')
    await click(sheetBtn('並びを作成'))
    const b = sheetBtn('仕入先')
    expect(b.textContent).toContain('1 / 2 品目')
    const { showAxisAssign, axisAssignInitial } = await import('../composables/appMenuState.js')
    await click(b)
    expect(sheet()).toBeNull()
    expect(showAxisAssign.value).toBe(true)
    expect(axisAssignInitial.value).toBe(0)
  })
})
