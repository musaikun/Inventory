// カレンダーの日から、業務の詳細・編集・コピーまでの通し（子タスク・いつか→始める・過去の予定・何日も続く予定）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
// 確認・お知らせはアプリの中のシート。答えは従来どおり confirm / alert の stub で決める（test-stubs/askConfirmBridge.js）
vi.mock('../composables/askConfirm.js', async (orig) => (await import('../test-stubs/askConfirmBridge.js')).bridge(await orig()))
import { createApp, h } from 'vue'
import { tick, click, type, sheet, btn, title, nameIn, go, chosen, tile, times, pickDay, value } from '../test-stubs/workForm.js'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useStore.js', async (orig) => ({ ...(await orig()), saveTaskToD1: vi.fn(async () => true), loadTasksFromD1: vi.fn(async () => []),
  saveChecklistToD1: vi.fn(async () => ({ ok: true })), saveMarkToD1: vi.fn(async () => ({ ok: true, result: null })), loadChecklistsFromD1: vi.fn(async () => null),
  loadTemplatesFromD1: vi.fn(async () => null), saveTemplateToD1: vi.fn(async () => ({ ok: true })),
  loadTaskNotesFromD1: vi.fn(async () => []) }))

let app = null, host = null, events
async function mount(comp, props = {}) {
  host = document.createElement('div'); document.body.appendChild(host)
  events = []
  app = createApp({ render: () => h(comp, { ...props, onClose: () => events.push('close'), onAdded: e => events.push(e) }) }); app.mount(host); await tick()
}
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.resetModules(); localStorage.setItem('_device_name', '高木'); localStorage.setItem('_journal_view_v1', 'list') })
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = '' })

const plus = n => { const d = new Date(); d.setDate(d.getDate() + n); return d }

describe('子タスク・いつか→始める', () => {
  it('いつかのやることを開くと子タスクを足せ、「始める」で今日から進行中になる', async () => {
    const { localDateKey } = await import('../utils/localDate.js')
    const T = await import('../composables/useTasks.js')
    T.addTask('', '換気扇の掃除')
    const { default: Journal } = await import('./JournalPage.vue')
    await mount(Journal)
    await click(host.querySelector(`.jm-c[data-date="${localDateKey()}"]`))
    const ad = [...host.querySelectorAll('.dt-ad')].find(x => x.textContent.includes('換気扇の掃除'))
    await click(ad.querySelector('.dt-ct') || ad)
    const sh = document.body.querySelector('.wp')
    expect(sh.querySelector('input[aria-label="子タスク"]'), '1つも無いうちは入れる欄を出さない').toBeNull()
    await click(sh.querySelector('[aria-label="子タスクを追加"]'))
    await type(sh.querySelector('input[aria-label="子タスク"]'), '業者に聞く')
    await click(sh.querySelector('[aria-label="子タスクを足す"]'))
    expect(T.aliveTasks.value.find(x => x.text === '換気扇の掃除').steps.map(x => x.text)).toEqual(['業者に聞く'])
    await click(btn('業者に聞く', sh))
    expect(T.aliveTasks.value.find(x => x.text === '換気扇の掃除').steps[0].done).toBe(true)
    await click(btn('始める', sh))
    expect(T.aliveTasks.value.find(x => x.text === '換気扇の掃除')).toMatchObject({ progress: 'doing', date: localDateKey() })
  })
})


describe('別の日にコピー・お気に入りに入れる（日誌のやること）', () => {
  it('やることを押す → 別の日にコピー → 日を2つ選ぶ → その2日に同じやること', async () => {
    const { localDateKey } = await import('../utils/localDate.js')
    const T = await import('../composables/useTasks.js')
    const today = localDateKey()
    T.addTask(today, '揚げ油の交換', null, '15:00', { note: '2缶' })
    const { default: JournalPage } = await import('./JournalPage.vue')
    await mount(JournalPage)
    await click(host.querySelector(`.jm-c[data-date="${today}"]`))
    const card = [...host.querySelectorAll('.dt-card, .dt-ct')].find(e => e.textContent.includes('揚げ油の交換'))
    await click(card)
    await click(document.body.querySelector('.wp [data-k=copy]'))
    const d = new Date(); d.setDate(d.getDate() + 3)
    const d2 = new Date(); d2.setDate(d2.getDate() + 4)
    const pick = async k => {
      let b = document.body.querySelector(`.cd-d[data-day="${k}"]`)
      if (!b) { await click(document.body.querySelector('.cd [aria-label="次の月"]')); b = document.body.querySelector(`.cd-d[data-day="${k}"]`) }
      await click(b)
    }
    await pick(localDateKey(d)); await pick(localDateKey(d2))
    await click(btn('2日にコピー'))
    const copies = T.aliveTasks.value.filter(t => t.text === '揚げ油の交換').map(t => [t.date, t.dueTime, t.note]).sort()
    expect(copies).toEqual([[today, '15:00', '2缶'], [localDateKey(d), '15:00', '2缶'], [localDateKey(d2), '15:00', '2缶']].sort())
  })
})


describe('子タスク（User決定 2026-11-11）', () => {
  it('子タスクは消せる。「チェック表から」のボタンは無い', async () => {
    const { localDateKey } = await import('../utils/localDate.js')
    const T = await import('../composables/useTasks.js')
    T.addTask(localDateKey(), '換気扇の掃除', null, null, { steps: [{ text: '業者に聞く' }, { text: '見積もり' }] })
    const { default: Journal } = await import('./JournalPage.vue')
    await mount(Journal)
    await click(host.querySelector(`.jm-c[data-date="${localDateKey()}"]`))
    const ad = [...host.querySelectorAll('.dt-ad')].find(x => x.textContent.includes('換気扇の掃除'))
    await click(ad.querySelector('.dt-ct'))
    const sh = document.body.querySelector('.wp')
    expect(btn('チェック表から', sh)).toBeUndefined()
    await click(sh.querySelector('[aria-label="業者に聞くを消す"]'))
    expect(T.aliveTasks.value.find(x => x.text === '換気扇の掃除').steps.map(x => x.text)).toEqual(['見積もり'])
    expect(sh.textContent).not.toContain('業者に聞く')
  })
})


describe('イベント（やることではない出来事・User決定 2026-11-11）', () => {
  it('過去の日にも入れられ、細い線で出る。済みの丸も数も無い。押すと直す・消す', async () => {
    const { localDateKey } = await import('../utils/localDate.js')
    const T = await import('../composables/useTasks.js')
    const past = localDateKey(plus(-3))
    const { default: Journal, openJournalDay } = await import('./JournalPage.vue')
    openJournalDay(past, { view: 'list' })
    await mount(Journal)
    await click(host.querySelector('.dt-fab'))
    expect(title()).toBe('予定を追加')   // 過ぎた日は、種類を選ばず予定だけ
    await type(nameIn(), '貸切パーティー')
    await type(times()[0], '18:00'); await type(times()[1], '21:00')
    await click(go())
    const ev = T.aliveTasks.value.find(t => t.text === '貸切パーティー')
    expect(ev).toMatchObject({ date: past, dueTime: '18:00', endTime: '21:00', category: 'event' })
    expect(T.tasksOn(past)).toHaveLength(0)                 // やることの数・期限切れには入らない
    expect(T.overdueTasks().some(t => t.id === ev.id)).toBe(false)
    const line = host.querySelector('.dt-evt')
    expect(line.textContent).toContain('貸切パーティー')
    expect(line.textContent).toContain('18:00〜21:00')
    expect(host.querySelector('.dt-ring')).toBeNull()
    expect(host.querySelector(`.dt-dot[aria-label="貸切パーティー"]`)).toBeNull()
    // 押すと詳細の画面。作った人は「直す」で同じ画面を開いて直す・消す（User 2026-12-06）
    await click(line)
    await click(document.body.querySelector('.wp [data-k=edit]'))
    expect(title()).toBe('予定を編集')
    expect(nameIn().value).toBe('貸切パーティー')
    await type(nameIn(), '貸切（30名）')
    await click(go())
    expect(T.aliveTasks.value.find(t => t.id === ev.id).text).toBe('貸切（30名）')
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await click(document.body.querySelector('.wp [data-k=end]'))
    await click(btn('削除する', document.body.querySelector('.ws')))
    expect(T.aliveTasks.value.some(t => t.id === ev.id)).toBe(false)
  })
})

describe('イベントの期間と月の線（User決定 2026-11-11）', () => {
  it('終わりの日を選ぶと何日も続くイベント。どの日にも出て、月のカレンダーには細い線「[名前]──」', async () => {
    const { localDateKey } = await import('../utils/localDate.js')
    const T = await import('../composables/useTasks.js')
    const { default: Journal } = await import('./JournalPage.vue')
    await mount(Journal)
    await click(host.querySelector('[aria-label="業務を追加"]'))
    await click(document.body.querySelector('.wk-g [data-k=event]'))
    await type(nameIn(), '店内改装')
    await click(tile('終わる日')); await pickDay('終わる日', localDateKey(plus(2)))
    await click(go())
    const ev = T.aliveTasks.value.find(t => t.text === '店内改装')
    expect(ev).toMatchObject({ category: 'event', date: localDateKey(), deadline: localDateKey(plus(2)) })
    expect(ev.progress ?? null).toBeNull()                        // 進行中にはしない
    for (const n of [0, 1, 2]) expect(T.eventsOn(localDateKey(plus(n))).map(t => t.id)).toEqual([ev.id])
    expect(T.eventsOn(localDateKey(plus(3)))).toEqual([])
    const line = host.querySelector(`.jm-span.event[data-span="${ev.id}"]`)
    if (line) {   // 月の境目では次の月に出る
      expect(line.querySelector('.lb').textContent).toBe('店内改装')
      expect(line.querySelector('i')).not.toBeNull()
      expect(host.querySelector('.jm-leg').textContent).toContain('イベント')
      await click(line)
      await click(document.body.querySelector('.wp [data-k=edit]'))
      expect(title()).toBe('予定を編集')
      expect(value('終わる日')).toBe(`${plus(2).getMonth() + 1}/${plus(2).getDate()}`)
    }
  })
})
