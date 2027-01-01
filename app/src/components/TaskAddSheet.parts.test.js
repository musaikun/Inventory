// 業務を追加の細部（分ける前に固定する）: 予定ボードのマスから・担当・見せる人・毎月の日・定期の時刻・項目の足し消し・
// 同じやることの確かめ・チェック表を作りに行く前の中身・日付と締め切りを外す・お休み／消すの失敗
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
vi.mock('../composables/askConfirm.js', async (orig) => (await import('../test-stubs/askConfirmBridge.js')).bridge(await orig()))
import { createApp, h, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useStore.js', async (orig) => ({ ...(await orig()), saveTaskToD1: vi.fn(async () => true), loadTasksFromD1: vi.fn(async () => []),
  saveChecklistToD1: vi.fn(async () => ({ ok: true })), saveMarkToD1: vi.fn(async () => ({ ok: true, result: null })), loadChecklistsFromD1: vi.fn(async () => null),
  loadTemplatesFromD1: vi.fn(async () => null), saveTemplateToD1: vi.fn(async () => ({ ok: true })),
  loadTaskNotesFromD1: vi.fn(async () => []) }))

let app = null, host = null, events
const tick = async () => { for (let i = 0; i < 6; i++) await nextTick() }
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const btn = (label, root = document.body) => [...root.querySelectorAll('button')].find(b => b.textContent.includes(label))
async function type(el, v) { el.value = v; el.dispatchEvent(new Event('input')); await tick() }
async function mount(props = {}) {
  const { default: Sheet } = await import('./TaskAddSheet.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  events = []
  app = createApp({ render: () => h(Sheet, { ...props, onClose: () => events.push('close'), onAdded: e => events.push(e), onTemplates: d => events.push({ templates: d }) }) })
  app.mount(host); await tick()
}
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.resetModules(); localStorage.setItem('_device_name', '高木') })
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = ''; vi.restoreAllMocks() })
const sheet = () => document.body.querySelector('.ta')
const row = id => sheet().querySelector(`[data-row="${id}"]`)
const fields = () => [...row('time').querySelectorAll('input[type=time]')]
const val = id => (id === 'time' ? fields().map(x => x.value).filter(Boolean).join('〜') || 'なし' : row(id)?.querySelector('.ta-v').textContent)
const kindOf = () => sheet().querySelector('[data-test="kind"]').textContent
const nameIn = () => sheet().querySelector('input[aria-label="名称"]')
const go = () => sheet().querySelector('.ta-go')
const plus = n => { const d = new Date(); d.setDate(d.getDate() + n); return d }
async function pickCal(k) {
  let c = sheet().querySelector(`.ta-cal [data-day="${k}"]`)
  if (!c) { await click(sheet().querySelector('[aria-label="次の月"]')); c = sheet().querySelector(`.ta-cal [data-day="${k}"]`) }
  await click(c)
}
async function staff(list) { (await import('../composables/useAuth.js')).staffNames.value = list }
async function tasks() { return (await import('../composables/useTasks.js')).aliveTasks.value }

describe('予定ボードのマスから開く', () => {
  it('始まりの時刻と、30分後の終わりが入る。日をまたぐなら終わりは入れない', async () => {
    await mount({ presetTime: '10:15' })
    expect(val('time')).toBe('10:15〜10:45')
    app.unmount(); host.remove()
    await mount({ presetTime: '23:45' })
    expect(val('time')).toBe('23:45')
  })

  it('担当はマスの人。知らない人なら自分（いなければ全員）', async () => {
    await staff([{ id: 's1', name: '佐藤' }, { id: 's2', name: '鈴木' }, { id: 'o', name: '店主', owner: true }])
    await mount({ presetWho: 'p:s2' })
    expect(val('who')).toBe('鈴木')
    app.unmount(); host.remove()
    await mount({ presetWho: 'p:zz' })
    expect(val('who')).toBe('全員')
  })
})

describe('担当と見せる人', () => {
  it('人を選ぶとその人の担当で足す。スタッフがいなければ担当の行は出さず、誰でもで足す', async () => {
    await staff([{ id: 's1', name: '佐藤' }])
    await mount()
    await type(nameIn(), '発注の確認')
    await click(row('who')); await click(btn('佐藤', sheet()))
    expect(sheet().querySelector('.ta-modal')).toBeNull()
    expect(val('who')).toBe('佐藤')
    await click(go())
    expect((await tasks()).find(x => x.text === '発注の確認')).toMatchObject({ assign: 'person', assigneeId: 's1' })
    app.unmount(); host.remove(); vi.resetModules()
    await mount()
    expect(row('who')).toBeNull()
    await type(nameIn(), '床の掃除'); await click(go())
    expect((await tasks()).find(x => x.text === '床の掃除').assign).toBe('anyone')
  })

  it('「全員」を選ぶと全員の担当', async () => {
    await staff([{ id: 's1', name: '佐藤' }])
    await mount({ presetWho: 'p:s1' })
    await type(nameIn(), '棚の整理')
    await click(row('who')); await click(btn('全員', sheet().querySelector('.ta-modal')))
    await click(go())
    expect((await tasks()).find(x => x.text === '棚の整理').assign).toBe('all')
  })

  it('登録した業務を直すときは、いまの担当（誰でも・未定）を出し、3つから選べる', async () => {
    await staff([{ id: 's1', name: '佐藤' }])
    const { addTask } = await import('../composables/useTasks.js')
    const t = addTask('2099-01-05', '倉庫の確認', { mode: 'anyone' })
    await mount({ editTaskOf: t })
    expect(val('who')).toBe('誰でも')
    await click(row('who'))
    expect([...sheet().querySelectorAll('.ta-list button > span')].map(x => x.firstChild.textContent)).toEqual(['誰でも', '全員', '未定', '佐藤'])
    await click(btn('未定', sheet().querySelector('.ta-modal'))); await click(go())
    expect((await tasks()).find(x => x.id === t.id).assign).toBe('none')
  })

  it('管理者は「見せる人」を管理者だけにできる。定期・チェック表付きの日のものには出さない', async () => {
    await mount()
    expect(val('vis')).toBe('全員')
    await click(row('vis')); await click(btn('管理者だけ', sheet()))
    expect(val('vis')).toBe('管理者だけ')
    await type(nameIn(), '売上の確認'); await click(go())
    expect((await tasks()).find(x => x.text === '売上の確認').visibility).toBe('admins')
    app.unmount(); host.remove()
    await mount()
    await click(row('repeat')); await click(btn('毎日', sheet())); await click(btn('完了', sheet()))
    expect(row('vis')).toBeNull()
  })
})

describe('繰り返しの日', () => {
  it('毎月は日を並べて出し（月末は最後）、もう一度押すと外れる。保存は「3,15,L」', async () => {
    await mount()
    await type(nameIn(), '月の締め')
    await click(row('repeat')); await click(btn('毎月', sheet()))
    const md = n => [...sheet().querySelectorAll('.ta-mdays button')].find(b => b.textContent === n)
    const first = sheet().querySelectorAll('.ta-mdays button.on')
    expect(first).toHaveLength(1)                       // 日付の日が最初から入る
    await click(first[0])
    await click(md('月末')); await click(md('15')); await click(md('3'))
    expect(val('repeat')).toBe('毎月 3日・15日・月末')
    await click(md('15'))
    expect(val('repeat')).toBe('毎月 3日・月末')
    await click(md('15')); await click(btn('完了', sheet()))
    await click(go())
    const { saveChecklistToD1 } = await import('../composables/useStore.js')
    expect(saveChecklistToD1).toHaveBeenLastCalledWith(expect.objectContaining({ name: '月の締め', repeat: 'monthly', repeatDays: '3,15,L' }))
  })

  it('毎週の曜日は並びを保ち、全部外すと足せない', async () => {
    await mount()
    await type(nameIn(), '仕込み')
    await click(row('repeat')); await click(btn('毎週', sheet()))
    const wd = n => [...sheet().querySelectorAll('.ta-sub .ta-seg')[1].querySelectorAll('button')].find(b => b.textContent === n)
    for (const b of sheet().querySelectorAll('.ta-sub .ta-seg')[1].querySelectorAll('button.on')) await click(b)
    expect(val('repeat')).toBe('毎週')
    expect(go().disabled).toBe(true)
    await click(wd('金')); await click(wd('月'))
    expect(val('repeat')).toBe('毎週 月・金')
    expect(go().disabled).toBe(false)
    await click(btn('毎日', sheet()))
    expect(val('repeat')).toBe('毎日')
  })

  it('定期の時刻は、×で外せる。繰り返しをやめると最初の時刻が1回の時刻になる', async () => {
    await mount()
    await click(row('repeat')); await click(btn('毎日', sheet())); await click(btn('完了', sheet()))
    await type(fields()[0], '09:00'); await click(btn('時刻を追加', row('time'))); await type(fields()[1], '07:30')
    await click(btn('時刻を追加', row('time'))); await type(fields()[2], '09:00')
    await click(row('time').querySelectorAll('.one button')[2])
    await click(sheet().querySelector('[aria-label="09:00を外す"]'))
    expect(val('time')).toBe('07:30')
    await click(row('repeat')); await click(btn('しない', sheet())); await click(btn('完了', sheet()))
    expect(val('time')).toBe('07:30')
  })
})

describe('時刻（1回のもの）', () => {
  it('始まりを終わりより後にすると、理由を出して登録を止める。空にすると時刻なしに戻る', async () => {
    await mount({ presetTime: '10:00' })
    await type(nameIn(), '打ち合わせ'); expect(go().disabled).toBe(false)
    await type(fields()[0], '11:00')                        // 終わりは 10:30 のまま
    expect(row('time').querySelector('[role=alert]').textContent).toContain('11:00より後'); expect(go().disabled).toBe(true)
    await type(fields()[1], '12:00')
    expect(val('time')).toBe('11:00〜12:00'); expect(go().disabled).toBe(false)
    await type(fields()[0], '')
    expect(val('time')).toBe('なし'); expect(fields()).toHaveLength(1)
  })
  it('時刻の無いタスクの編集は「までに」から始まり、開いただけでは変更にならない', async () => {
    const { taskOptions } = await import('../composables/taskFeatures.js'); taskOptions.value = true
    const T = await import('../composables/useTasks.js'); const { localDateKey } = await import('../utils/localDate.js')
    await mount({ editTaskOf: { ...T.addTask(localDateKey(), '発注') } })
    expect(row('time').querySelector('select').value).toBe('by')
    await click(btn('閉じる', sheet())); expect(events).toEqual(['close'])
  })
  it('意味を決めていない記録を直しても、選ばなければ意味は付かず、終わりの時刻も残る', async () => {
    const { taskOptions } = await import('../composables/taskFeatures.js'); taskOptions.value = true
    const T = await import('../composables/useTasks.js'); const { localDateKey } = await import('../utils/localDate.js')
    const t = T.addTask(localDateKey(), '面談', null, '15:00', { endTime: '16:00' })
    await mount({ editTaskOf: { ...t } })
    expect(val('time')).toBe('15:00〜16:00'); expect(row('time').querySelector('select').value).toBe('')
    await type(nameIn(), '面談A'); await click(go()); await tick()
    const x = (await tasks()).find(v => v.id === t.id)
    expect(x).toMatchObject({ text: '面談A', dueTime: '15:00', endTime: '16:00' }); expect(x.timeMode ?? null).toBeNull()
  })
})

describe('チェック表の項目をこの場で直す', () => {
  async function withList() {
    const { STORAGE_KEYS } = await import('../utils/storageKeys.js')
    localStorage.setItem(STORAGE_KEYS.taskTemplates, JSON.stringify([{ id: 'tp1', kind: 'checklist', name: '閉店', data: { items: [{ id: 'a', text: '火の元' }, { id: 'b', text: '施錠' }] }, sort: 1 }]))
    vi.resetModules()
    await mount()
    await click(row('list')); await click(btn('閉店', sheet()))
  }
  const shown = () => [...sheet().querySelectorAll('.ta-items li input')].map(e => e.value)

  it('足す（Enter・ボタン）、空にして離れると消える、✕で消す。全部消すと「なし」', async () => {
    await withList()
    expect(val('list')).toBe('閉店')
    const add = sheet().querySelector('input[aria-label="項目を足す"]')
    await type(add, '  ガス栓  ')
    expect(btn('足す', sheet())).toBeTruthy()
    add.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await tick()
    expect(shown()).toEqual(['火の元', '施錠', 'ガス栓'])
    expect(add.value).toBe('')
    await type(add, '   ')
    expect(btn('足す', sheet().querySelector('.ta-it-add'))).toBeUndefined()
    await type(add, '窓'); await click(btn('足す', sheet().querySelector('.ta-it-add')))
    expect(shown()).toEqual(['火の元', '施錠', 'ガス栓', '窓'])
    const second = sheet().querySelectorAll('.ta-items li input')[1]
    await type(second, '  '); second.dispatchEvent(new Event('blur')); await tick()
    expect(shown()).toEqual(['火の元', 'ガス栓', '窓'])
    for (const label of ['火の元', 'ガス栓']) await click(sheet().querySelector(`[aria-label="${label}を消す"]`))
    expect(val('list')).toBe('閉店')
    await click(sheet().querySelector('[aria-label="窓を消す"]'))
    expect(val('list')).toBe('なし')
  })

  it('「なし」を選ぶと外れる', async () => {
    await withList()
    await click(row('list')); await click(btn('なし', sheet().querySelector('.ta-modal')))
    expect(shown()).toEqual([])
    expect(val('list')).toBe('なし')
  })

  it('チェック表の編集へ行くと、打った中身を親に預ける', async () => {
    await withList()
    await type(nameIn(), '閉店作業')
    await click(row('list')); await click(btn('チェック表の編集', sheet()))
    const d = events.find(e => e.templates)?.templates
    expect(d).toMatchObject({ name: '閉店作業', repeat: 'none', who: 'all', adminsOnly: false, itemsName: '閉店' })
    expect(d.items.map(x => x.text)).toEqual(['火の元', '施錠'])
  })
})

describe('チェック表を作りに行って戻ったとき', () => {
  it('預けた中身が戻る。新しく選んでいなければ前のチェック表のまま。戻った中身は「入力中」として閉じる前に確かめる', async () => {
    const draft = { name: '月末の棚卸', note: '冷凍も', day: '', time: '', endTime: '', deadline: '', tbd: true, repeat: 'none', weekdays: [], monthDays: [], times: [],
      who: 'all', adminsOnly: true, items: [{ id: 'x1', text: '冷蔵' }], itemsName: '棚卸' }
    await mount({ draft })
    expect(nameIn().value).toBe('月末の棚卸')
    expect(sheet().querySelector('textarea[aria-label="メモ"]').value).toBe('冷凍も')
    expect(kindOf()).toBe('締め切り未定')
    expect(val('vis')).toBe('管理者だけ')
    expect(val('list')).toBe('棚卸')
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await click(document.body.querySelector('.ta-bg'))
    expect(ask).toHaveBeenCalledWith('入力中の業務を捨てて閉じますか？')
    expect(events).toEqual([])
  })

  it('新しく選んだチェック表があればそちら', async () => {
    const draft = { name: 'a', items: [{ id: 'x1', text: '冷蔵' }], itemsName: '棚卸' }
    await mount({ draft, checklist: { name: '開店', data: { items: [{ text: '看板' }] } } })
    expect(val('list')).toBe('開店')
    expect([...sheet().querySelectorAll('.ta-items li input')].map(e => e.value)).toEqual(['看板'])
  })
})

describe('同じやることがもうあるとき', () => {
  it('ホーム一時保存は登録せずに入力を親へ返す',async()=>{
    const onKeep=vi.fn()
    await mount({allowDraft:true,onKeep})
    await type(nameIn(),'引き継ぎの下書き')
    await click([...sheet().querySelectorAll('button')].find(b=>b.textContent==='一時保存'))
    expect(onKeep).toHaveBeenCalledWith(expect.objectContaining({draft:expect.objectContaining({name:'引き継ぎの下書き'})}))
    expect((await tasks()).some(t=>t.text==='引き継ぎの下書き')).toBe(false)
  })

  it('打っている途中は端末に置き、登録か取り消しで消える。白紙で開いても前の下書きは残る',async()=>{
    const { shopCode } = await import('../composables/storeShopCode.js')
    const { readDraft } = await import('../composables/workDraft.js')
    shopCode.value='SHOPAA'
    await mount()
    await type(nameIn(),'途中')
    expect(readDraft('auto')?.draft.name).toBe('途中')
    app.unmount(); host.remove()
    await mount()
    expect(readDraft('auto')?.draft.name).toBe('途中')
    await type(nameIn(),'別の業務'); await click(go())
    expect(readDraft('auto')).toBeNull()
  })

  it('訊いて、やめれば足さない。それでも足すなら足す（SYNC-1・User 2027-01-01 に戻した）', async () => {
    await mount()
    await type(nameIn(), '冷蔵庫の温度'); await click(go())
    expect(events.filter(e => e === 'close')).toHaveLength(1)
    app.unmount(); host.remove()
    await mount()
    await type(nameIn(), '冷蔵庫の温度')
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await click(go())
    expect(ask).toHaveBeenCalledWith(expect.stringContaining('「冷蔵庫の温度」はもうあります'))
    expect((await tasks()).filter(x => x.text === '冷蔵庫の温度')).toHaveLength(1)
    expect(events).toEqual([])
    expect(go().disabled).toBe(false)                 // 押せる状態に戻る
    ask.mockReturnValue(true)
    await click(go())
    expect((await tasks()).filter(x => x.text === '冷蔵庫の温度')).toHaveLength(2)
    expect(events).toContain('close')
  })

  it('名前が空なら知らせる', async () => {
    await mount()
    sheet().dispatchEvent(new Event('submit')); await tick()
    expect(sheet().querySelector('.ta-err').textContent).toBe('名前を入れてください')
  })
})

describe('日付と締め切り', () => {
  it('「日付なしにする」は繰り返しと時刻も外し、締め切りは残す', async () => {
    const { localDateKey } = await import('../utils/localDate.js')
    await mount({ presetTime: '09:00' })
    await click(row('deadline')); await pickCal(localDateKey(plus(6)))
    await click(row('day')); await click(btn('日付なしにする', sheet()))
    expect(row('time')).toBeNull()
    expect(val('deadline')).not.toBe('なし')
    expect(kindOf()).toContain('まで')
    await click(row('day')); await pickCal(localDateKey(plus(1)))
    expect(val('time')).toBe('なし')                      // 日付を入れ直しても前の時刻は戻らない
  })

  it('締め切りは日付より後だけ選べる。日付を締め切り以後にすると締め切りは外れる', async () => {
    const { localDateKey } = await import('../utils/localDate.js')
    await mount()
    await click(row('deadline'))
    expect(sheet().querySelector(`[data-day="${localDateKey()}"]`).disabled).toBe(true)
    await pickCal(localDateKey(plus(2)))
    await click(row('day')); await pickCal(localDateKey(plus(2)))
    expect(val('deadline')).toBe('なし')
    expect(kindOf()).toBe('予定')
  })

  it('やることは過去の日を選べない。イベントは選べる', async () => {
    const { localDateKey } = await import('../utils/localDate.js')
    await mount()
    const y = localDateKey(plus(-1))
    await click(row('day'))
    const cell = () => sheet().querySelector(`[data-day="${y}"]`) ?? null
    if (!cell()) await click(sheet().querySelector('[aria-label="前の月"]'))
    expect(cell().disabled).toBe(true)
    await click(btn('完了', sheet()))
    await click(btn('予定', sheet()))
    await click(row('day'))
    if (!cell()) await click(sheet().querySelector('[aria-label="前の月"]'))
    expect(cell().disabled).toBe(false)
  })
})

describe('定期を直すときのお休み・消す', () => {
  const cl = { id: 'c1', name: '朝の点検', items: [{ id: 'i1', text: '温度' }], repeat: 'daily', repeatDays: null, dueTimes: [], startDate: '2026-01-01', assign: 'anyone', paused: false }

  it('お休み・消すに失敗したら知らせて閉じない（無い定期）', async () => {
    await mount({ editOf: cl })
    await click(btn('一時停止', sheet())); await tick()
    expect(sheet().querySelector('.ta-err').textContent).toBe('この繰り返しを編集できるのは、作った人と管理者だけです')
    expect(events).toEqual([])
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await click(btn('削除', sheet().querySelector('.ta-edit-row'))); await tick()
    expect(ask).toHaveBeenCalledWith(expect.stringContaining('「朝の点検」を削除しますか？'))
    expect(sheet().querySelector('.ta-err').textContent).toBe('この繰り返しを削除できるのは、作った人と管理者だけです')
    expect(events).toEqual([])
    expect(btn('削除', sheet().querySelector('.ta-edit-row')).disabled).toBe(false)
  })
})

describe('ホームのタスク登録', () => {
  it('担当者を変えて明日を選んでも詳細設定を開閉できる', async () => {
    await staff([{ id: 's', name: '佐藤' }, { id: 'o', name: '店主', owner: true }])
    await mount({ quick: true })
    const select = sheet().querySelector('select')
    select.value = 'none'
    select.dispatchEvent(new Event('change'))
    await click(btn('明日'))
    expect(row('repeat')).toBeNull()
    await click(btn('詳細設定'))
    expect(row('repeat')).toBeTruthy()
    await click(btn('詳細設定'))
    expect(select.value).toBe('none')
    expect(btn('明日').getAttribute('aria-pressed')).toBe('true')
  })
  it('チェック表から名前と編集できる項目を引き継ぐ', async () => {
    await mount({ quick: true, checklist: { name: '開店', data: { items: [{ text: '看板' }] } } })
    expect(sheet().querySelector('[aria-label="業務名"]').value).toBe('開店')
    expect(sheet().querySelector('[aria-label="項目1"]').value).toBe('看板')
  })

  // 0063: 時刻の意味・完了の通知・登録と同時の添付
  const on = async (v = true) => { const m = await import('../composables/taskFeatures.js'); m.taskOptions.value = v; m.extendedTasks.value = v }
  const chip = t => [...sheet().querySelectorAll('.chips button')].find(b => b.textContent.includes(t))
  const jobName = () => sheet().querySelector('[aria-label="業務名"]')
  async function attach(...names) {
    const input = sheet().querySelector('input[type=file]')
    Object.defineProperty(input, 'files', { configurable: true, value: names.map(n => new File(['x'], n)) })
    input.dispatchEvent(new Event('change')); await tick()
  }
  const settle = async () => { for (let i = 0; i < 8; i++) { await new Promise(r => setTimeout(r)); await tick() } }

  it('時刻は「までに」が初め。「から」にすると終わりも選べ、「までに」へ戻すと終わりは外れる', async () => {
    await on(); await mount({ quick: true })
    await type(jobName(), '発注'); await click(btn('詳細設定'))
    const field = n => fields()[n]
    const meaning = async v => { const x = sheet().querySelector('[aria-label="時刻の意味"]'); x.value = v; x.dispatchEvent(new Event('change')); await tick() }
    expect(sheet().querySelector('.ta-modal'), '別の画面を開かずその場で入れる').toBeNull()
    await type(field(0), '15:00')
    expect(field(1)).toBeUndefined()
    expect(chip('15:00までに')).toBeTruthy()
    await meaning('from'); await type(field(1), '14:00')
    expect(row('time').querySelector('[role=alert]').textContent).toContain('15:00より後'); expect(go().disabled).toBe(true)
    await type(field(1), '16:00')
    expect(chip('15:00〜16:00')).toBeTruthy(); expect(go().disabled).toBe(false)
    await meaning('by')
    expect(chip('15:00までに')).toBeTruthy()
    await click(go()); await settle()
    expect((await tasks()).find(x => x.text === '発注')).toMatchObject({ dueTime: '15:00', endTime: null, timeMode: 'by', notifyDone: false })
  })
  it('繰り返しの時刻は、その場で1日に何回も入れられる', async () => {
    await on(); await mount({ quick: true })
    await type(jobName(), '温度の確認'); await click(btn('詳細設定'))
    await click(row('repeat')); await click(btn('毎日', sheet().querySelector('.ta-modal'))); await click(btn('完了', sheet().querySelector('.ta-modal')))
    await type(fields()[0], '15:00'); await click(btn('時刻を追加', row('time'))); await type(fields()[1], '09:00')
    expect(fields().map(x => x.value), '打っている間は並びを変えない').toEqual(['15:00', '09:00'])
    expect(chip('09:00・15:00')).toBeTruthy()
    await click(row('time').querySelector('[aria-label="15:00を外す"]')); expect(chip('09:00')).toBeTruthy()
  })
  it('対応していない Worker では意味・通知・添付を出さず、送りもしない', async () => {
    await staff([{ id: 's', name: '佐藤' }]); await mount({ quick: true })
    await type(jobName(), '発注'); await click(btn('詳細設定'))
    expect(sheet().querySelector('input[type=file]')).toBeNull()
    expect(sheet().textContent).not.toContain('完了時に通知')
    expect(row('time').querySelector('input[type=time]')).toBeTruthy(); expect(row('time').querySelector('select')).toBeNull()
    await click(go()); await settle()
    expect((await tasks()).find(x => x.text === '発注')).not.toHaveProperty('timeMode')
  })
  it('完了の通知は初めオフ。人がいる店だけに出し、個別に外せる', async () => {
    await on(); await staff([{ id: 's', name: '佐藤' }]); await mount({ quick: true })
    await type(jobName(), '清掃'); await click(btn('詳細設定'))
    const box = [...sheet().querySelectorAll('.settings input[type=checkbox]')][0]
    expect(box.checked).toBe(false)
    box.checked = true; box.dispatchEvent(new Event('change')); await tick()
    await click(chip('完了通知')); expect(chip('完了通知')).toBeFalsy()
    box.checked = true; box.dispatchEvent(new Event('change')); await tick()
    await click(go()); await settle()
    expect((await tasks()).find(x => x.text === '清掃').notifyDone).toBe(true)
  })
  it('保存できない組み合わせ（通知と繰り返し）は、黙って捨てずに登録を止める', async () => {
    await on(); await mount({ quick: true })
    await type(jobName(), '点検'); await click(btn('詳細設定')); await attach('手順.pdf')
    await click(row('repeat')); await click(btn('毎日', sheet())); await click(btn('完了', sheet().querySelector('.ta-modal')))
    expect(go().disabled).toBe(true)
    expect(sheet().textContent).toContain('保存できない設定があります')
    await click(chip('添付 1件')); expect(go().disabled).toBe(false)
  })
  it('定期にも、対応する Worker なら登録と同時に添付を送る', async () => {
    await on(); (await import('../composables/taskFeatures.js')).ownFiles.value = true
    await mount({ quick: true })
    const { apiFetch } = await import('../utils/api.js')
    const { shopCode } = await import('../composables/storeShopCode.js'); shopCode.value = 'SHOPAA'
    const sent = []
    apiFetch.mockImplementation(async path => { if (String(path).includes('/files')) sent.push(path); return {} })
    await type(jobName(), '点検'); await click(btn('詳細設定')); await attach('手順.pdf')
    await click(row('repeat')); await click(btn('毎日', sheet())); await click(btn('完了', sheet().querySelector('.ta-modal')))
    expect(go().disabled).toBe(false)
    await click(go()); await settle()
    expect(sent).toEqual([expect.stringMatching(/^\/store\/SHOPAA\/tasks\/cl_[\w-]+\/files\?of=routine$/)])
    expect(events).toContain('close')
  })
  it('添付を送れなければ画面に残し、送り直しでは残りだけを送る（業務は1件のまま）', async () => {
    await on(); await mount({ quick: true })
    const { apiFetch } = await import('../utils/api.js')
    const { shopCode } = await import('../composables/storeShopCode.js'); shopCode.value = 'SHOPAA'
    const sent = []; let fail = true
    apiFetch.mockImplementation(async (path, o) => {
      if (!String(path).endsWith('/files')) return {}
      const n = o.body.get('file').name; sent.push(n)
      if (fail && n === 'b.pdf') throw new Error('offline')
      return { ok: true }
    })
    await type(jobName(), '検品'); await click(btn('詳細設定'))
    await attach('a.pdf', 'b.pdf', 'c.exe')
    expect(sheet().textContent).toContain('c.exe：')
    await click(go()); await settle()
    expect(events).toEqual([])
    expect(sheet().querySelector('.ta-err').textContent).toContain('業務は登録しました。添付1件')
    fail = false
    await click(btn('添付を送り直す')); await settle()
    expect(sent).toEqual(['a.pdf', 'b.pdf', 'b.pdf'])
    expect(events).toContain('close')
    expect((await tasks()).filter(x => x.text === '検品')).toHaveLength(1)
  })
})

describe('定期の持ち越しと、1日だけの変更（0064）', () => {
  async function open() {
    localStorage.setItem('_actor_id', 'me')
    const { STORAGE_KEYS } = await import('../utils/storageKeys.js')
    const { isAdmin } = await import('../composables/useAuth.js')
    const cl = { id: 'c1', name: '朝の点検', items: [{ id: 'i1', text: '温度' }], repeat: 'daily', repeatDays: null, dueTimes: [], startDate: '2026-01-01', assign: 'anyone', paused: false, carryFrom: '2026-01-05', updatedAt: 'v1' }
    localStorage.setItem(STORAGE_KEYS.checklists, JSON.stringify({ lists: [cl], runs: {} }))
    vi.resetModules()
    ;(await import('../composables/taskFeatures.js')).routineOptions.value = true
    await mount({ editOf: cl })
    const { saveChecklistToD1 } = await import('../composables/useStore.js')
    saveChecklistToD1.mockClear()
    void isAdmin
    return saveChecklistToD1
  }
  const admin = async () => (await import('../composables/useAuth.js')).isAdmin.value

  it('直すとき、持ち越しは今の設定のまま送る', async () => {
    const save = await open()
    expect(await admin()).toBe(true)
    expect(val('repeat')).toContain('持ち越す')
    await type(nameIn(), '朝の点検2'); await click(go()); await tick()
    expect(save.mock.calls[0][0]).toMatchObject({ id: 'c1', name: '朝の点検2', carryOver: true })
    expect(save.mock.calls[0][0]).not.toHaveProperty('onlyDate')
  })
  it('1日だけなら、その日と元の版を送る。繰り返しも変えていたら止める', async () => {
    const save = await open()
    await click(btn('1日だけ', sheet()))
    const day = sheet().querySelector('.rs select').value
    expect(day).toMatch(/^\d{4}-/)
    await type(nameIn(), '短縮'); await click(go()); await tick()
    expect(save.mock.calls[0][0]).toMatchObject({ id: 'c1', onlyDate: day, name: '短縮', baseUpdatedAt: 'v1' })
    app.unmount(); host.remove(); document.body.innerHTML = ''
    const again = await open()
    await click(btn('1日だけ', sheet()))
    await click(row('repeat')); await click(btn('毎月', sheet())); await click(btn('完了', sheet()))
    await click(go()); await tick()
    expect(again).not.toHaveBeenCalled()
    expect(sheet().querySelector('.ta-err').textContent).toContain('1日だけの変更では')
  })
})
