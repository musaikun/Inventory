// 業務の登録（UX-001）: 種類ごとに要る欄だけを出す・「必要なら」・担当・時刻・下書き・同じ業務・添付・自分のみと複数人
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
vi.mock('../composables/askConfirm.js', async (orig) => (await import('../test-stubs/askConfirmBridge.js')).bridge(await orig()))
import { createApp, h } from 'vue'
import { tick, click, type, set, check, sheet, btn, title, nameIn, go, cancel, why, err, group, chosen, tile, tiles, value, panel, times, dayCell, pickDay, itemTexts, addItem, show, slot, slotValue } from '../test-stubs/workForm.js'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', ApiError: Error, apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useStore.js', async (orig) => ({ ...(await orig()), saveTaskToD1: vi.fn(async () => true), loadTasksFromD1: vi.fn(async () => []),
  saveChecklistToD1: vi.fn(async () => ({ ok: true })), loadChecklistsFromD1: vi.fn(async () => null), loadTemplatesFromD1: vi.fn(async () => null), saveTemplateToD1: vi.fn(async () => ({ ok: true })) }))

let app = null, host = null, events
async function mount(props = {}) {
  const { default: Sheet } = await import('./TaskAddSheet.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  events = []
  app = createApp({ render: () => h(Sheet, { ...props, onClose: () => events.push('close'), onAdded: e => events.push(e), onKeep: d => events.push({ keep: d }) }) })
  app.mount(host); await tick()
}
function leave() { app.unmount(); host.remove() }
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.resetModules(); localStorage.setItem('_device_name', '高木') })
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = ''; vi.restoreAllMocks() })

const key = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const TEAM = [{ id: 's1', name: '佐藤' }, { id: 's2', name: '鈴木' }, { id: 'o', name: '店主', owner: true }]
const staff = async list => { (await import('../composables/useAuth.js')).staffNames.value = list }
const features = async (...on) => { const m = await import('../composables/taskFeatures.js'); for (const k of on) m[k].value = true }
const tasks = async () => (await import('../composables/useTasks.js')).aliveTasks.value
const made = async name => (await tasks()).find(x => x.text === name)
const savedList = async () => (await import('../composables/useStore.js')).saveChecklistToD1.mock.lastCall[0]
const settle = async () => { for (let i = 0; i < 8; i++) { await new Promise(r => setTimeout(r)); await tick() } }
const shop = async () => { (await import('../composables/storeShopCode.js')).shopCode.value = 'SHOPAA' }
const seed = async list => { localStorage.setItem((await import('../utils/storageKeys.js')).STORAGE_KEYS.taskTemplates, JSON.stringify(list)); vi.resetModules() }

describe('中身ごとに、要る欄だけを使えるようにする', () => {
  it('タスク: 今日で登録。日付を未定にすると「いつか」で、時刻は出さない', async () => {
    await mount()
    expect([title(), go().textContent, chosen('日付')]).toEqual(['タスクを追加', '登録', ['今日']])
    await type(nameIn(), '発注'); await click(go())
    expect(await made('発注')).toMatchObject({ date: key(0) })
    expect(events).toEqual([{ kind: 'today', name: '発注', edited: false }, 'close'])
    leave()
    await mount()
    await click(tile('時刻')); await type(times()[0], '09:00')
    await show('日付'); await click(btn('未定', group('日付')))
    expect(sheet().textContent).toContain('ホームの「いつか」に入ります')
    expect(tiles()).not.toContain('時刻')
    await click(btn('明日', group('日付')))
    expect(value('時刻'), '日付を入れ直しても前の時刻は戻らない').toBe('')
    await click(btn('未定', group('日付')))
    await type(nameIn(), '棚の整理'); await click(go())
    expect((await made('棚の整理')).date ?? '').toBe('')
    expect(events[0]).toMatchObject({ kind: 'someday' })
  })
  it('繰り返し: 毎日から。曜日・日を選ぶ。全部外すと理由を出して止める。時刻は1日に何回も', async () => {
    await mount({ startKind: 'repeat' })
    await type(nameIn(), '温度の確認')
    expect([title(), chosen('繰り返し'), group('日付')]).toEqual(['タスクを追加', ['毎日'], null])
    await click(btn('毎週', group('繰り返し')))
    for (const b of group('曜日').querySelectorAll('[aria-pressed=true]')) await click(b)
    expect([why(), go().disabled]).toEqual(['曜日を選んでください', true])
    await click(btn('金', group('曜日'))); await click(btn('月', group('曜日')))
    expect(why()).toBe('')
    await click(tile('時刻'))
    await type(times()[0], '15:00'); await click(btn('時刻を追加', sheet())); await type(times()[1], '09:00')
    expect(times().map(x => x.value), '打っている間は並びを変えない').toEqual(['15:00', '09:00'])
    expect(value('時刻')).toBe('09:00・15:00')
    await click(btn('時刻を追加', sheet())); await type(times()[2], '11:00')
    await click(sheet().querySelector('[aria-label="15:00を外す"]'))
    await pickDay('始める日', key(12))
    await click(go())
    expect(await savedList()).toMatchObject({ name: '温度の確認', repeat: 'weekly', repeatDays: '1,5', dueTimes: ['09:00', '11:00'], startDate: key(12) })
  })
  it('毎月は日を並べ（月末は最後）、もう一度押すと外れる', async () => {
    await mount({ startKind: 'repeat' })
    await type(nameIn(), '月の締め'); await click(btn('毎月', group('繰り返し')))
    const md = n => [...sheet().querySelectorAll('.ta-mdays button')].find(b => b.textContent === n)
    const first = sheet().querySelectorAll('.ta-mdays [aria-pressed=true]')
    expect(first).toHaveLength(1)                       // 今日の日が最初から入る
    await click(first[0]); expect(why()).toBe('日を選んでください')
    for (const d of ['月末', '15', '3']) await click(md(d))
    await click(go())
    expect(await savedList()).toMatchObject({ repeat: 'monthly', repeatDays: '3,15,L' })
  })
  it('予定: 過ぎた日も選べ、始まり・終わり・終わる日を持てる。担当とサブタスクは無い', async () => {
    await staff(TEAM)
    await mount({ startKind: 'event', date: key(-3) })
    expect([title(), tiles()]).toEqual(['予定を追加', ['日付', '時刻', 'メモ']])
    expect((await dayCell('日付', key(-1))).disabled).toBe(false)
    await pickDay('日付', key(0))
    await type(nameIn(), '改装'); await show('時刻'); await type(times()[0], '10:00'); await type(times()[1], '09:30')
    expect([why(), go().disabled]).toEqual(['終わりの時刻は10:00より後にしてください', true])
    await type(times()[1], '12:00')
    await pickDay('終わる日', key(2))
    await click(go())
    expect(await made('改装')).toMatchObject({ category: 'event', date: key(0), deadline: key(2), dueTime: '10:00', endTime: '12:00' })
  })
  it('期間: タスクは終わる日を持て、サブタスクを付けてもタスクのまま。始まりを後ろへずらすか未定にすると外れる', async () => {
    await mount()
    await type(nameIn(), '床の張り替え'); 
    expect((await dayCell('終わる日', key(0))).disabled).toBe(true)
    await pickDay('終わる日', key(3))
    await show('サブタスク'); await addItem('荷物を動かす'); await click(tile('メモ')); await type(panel().querySelector('textarea'), '業者は9時')
    expect(why()).toBe('')
    await click(go())
    const t = await made('床の張り替え')
    expect(t).toMatchObject({ date: key(0), deadline: key(3), note: '業者は9時' }); expect(t.progress ?? null).toBeNull()
    expect(t.steps.map(x => x.text)).toEqual(['荷物を動かす'])
    leave()
    await mount(); await pickDay('終わる日', key(1)); await show('日付'); await click(btn('明日', group('日付'))); expect(slotValue('終わる日')).toBe('なし')
    await pickDay('終わる日', key(2)); await show('日付'); await click(btn('未定', group('日付'))); expect(slot('終わる日').disabled).toBe(true)
    await click(btn('今日', group('日付'))); expect(slotValue('終わる日')).toBe('なし')
  })
  it('期間: 終わる日を入れた自分の業務は「進行中」に入る。繰り返しは終わる日を決められる（対応する Worker だけ）', async () => {
    await mount()
    await type(nameIn(), '改装の準備'); await pickDay('終わる日', key(5)); await click(go())
    expect(await made('改装の準備')).toMatchObject({ date: key(0), deadline: key(5) }); expect(events[0].kind).toBe('progress')
    leave(); await staff(TEAM); await mount(); await type(nameIn(), '引き継ぎ'); await pickDay('終わる日', key(5)); await click(go()); expect(events[0].kind, '誰でもの分は進行中に入らない').toBe('today')
    leave(); await staff([]); await mount({ startKind: 'repeat' }); expect(slot('終わる日').disabled).toBe(true)
    leave(); await features('routineEnd'); await mount({ startKind: 'repeat' })
    await type(nameIn(), '夏の水やり'); await pickDay('終わる日', key(9)); await click(go())
    expect(await savedList()).toMatchObject({ repeat: 'daily', endDate: key(9) })
  })
  it('繰り返しは「日付」の中で決める。やめればタスクに戻り、時刻も残る。欄の並びは変わらない', async () => {
    await features('routineEnd'); await mount(); await type(nameIn(), '検温')
    const slots = () => [...group('決めるもの').querySelectorAll('span')].map(x => x.textContent)
    expect(slots()).toEqual(['日付', '終わる日', '繰り返し'])
    await show('時刻'); await type(times()[0], '09:00')
    await show('繰り返し'); await click(btn('毎日', group('繰り返し')))
    expect([slots(), value('日付'), value('時刻'), title()]).toEqual([['始める日', '終わる日', '繰り返し'], '毎日', '09:00', 'タスクを追加'])
    await click(btn('しない', group('繰り返し'))); expect([value('日付'), value('時刻')]).toEqual(['今日', '09:00'])
    await click(btn('毎週', group('繰り返し'))); await click(go())
    expect(await savedList()).toMatchObject({ name: '検温', repeat: 'weekly', dueTimes: ['09:00'] })
  })
  it('種類を変えても名前・メモは残る。選ぶのはタスクと予定だけ', async () => {
    await mount({ startKind: 'event', date: key(-2) })
    await type(nameIn(), '棚卸の準備'); await click(tile('メモ')); await type(panel().querySelector('textarea'), '冷凍も')
    await click(btn('種類を変える'))
    expect([...document.body.querySelectorAll('.wk-g b')].map(x => x.textContent)).toEqual(['タスク', '予定'])
    await click(document.body.querySelector('.wk-g [data-k=task]'))
    expect([title(), nameIn().value, value('メモ'), chosen('日付')]).toEqual(['タスクを追加', '棚卸の準備', 'あり', ['今日']])
  })
})

describe('担当・見せる人', () => {
  it('人のいる店だけに出す。誰でも・人を選ぶ・未定。人を選ぶだけでは登録できない', async () => {
    await mount(); expect(group('担当')).toBeNull(); leave()
    await staff(TEAM)
    await mount()
    await show('担当'); expect(chosen('担当')).toEqual(['誰でも'])
    await type(nameIn(), '倉庫の確認'); await click(btn('人を選ぶ', group('担当')))
    expect([why(), go().disabled]).toEqual(['担当する人を選んでください', true])
    await click(btn('佐藤', group('担当する人'))); await click(go())
    expect(await made('倉庫の確認')).toMatchObject({ assign: 'person', assigneeId: 's1', assigneeName: '佐藤' })
    leave(); await mount({ startKind: 'repeat' }); await show('担当')
    expect([...group('担当').querySelectorAll('button')].map(b => b.textContent), '繰り返しに未定は無い').toEqual(['誰でも', '人を選ぶ'])
  })
  it('自分が選べる店では、自分が初めの担当', async () => {
    localStorage.setItem('_actor_id', 's1')
    await staff(TEAM); const { isMeId } = await import('../composables/useDeviceId.js')
    if (!isMeId('s1')) return
    await mount(); await show('担当'); expect(chosen('担当')).toEqual(['自分'])
  })
  it('管理者だけに見せる・完了の通知は「その他」。サブタスクを付けても残る', async () => {
    await features('taskOptions', 'extendedTasks'); await staff(TEAM); await mount()
    await type(nameIn(), '面談の準備'); await click(tile('その他'))
    const [notify, admins] = panel().querySelectorAll('.wf-tg input')
    expect([notify.checked, admins.checked]).toEqual([false, false])
    await check(notify); await check(admins)
    expect(value('その他')).toBe('通知・管理者だけ')
    await show('サブタスク'); await addItem('資料')
    expect(why()).toBe('')
    await click(go()); await settle()
    expect(await made('面談の準備')).toMatchObject({ visibility: 'admins', notifyDone: true, steps: [{ text: '資料', done: false }] })
  })
})

describe('時刻', () => {
  it('「までに」が初め。「から」にすると終わりも選べ、「までに」へ戻すと終わりは外れる', async () => {
    await features('taskOptions'); await mount()
    await type(nameIn(), '発注'); await click(tile('時刻')); await type(times()[0], '15:00')
    expect([times().length, value('時刻')]).toEqual([1, '15:00までに'])
    await set(panel().querySelector('select'), 'from'); await type(times()[1], '14:00')
    expect(why()).toContain('15:00より後')
    await type(times()[1], '16:00'); expect(value('時刻')).toBe('15:00〜16:00')
    await set(panel().querySelector('select'), 'by'); await click(go()); await settle()
    expect(await made('発注')).toMatchObject({ dueTime: '15:00', endTime: null, timeMode: 'by', notifyDone: false })
  })
  it('対応していない Worker では意味・通知・添付を出さず、送りもしない', async () => {
    await mount(); await type(nameIn(), '発注')
    expect(tiles()).toEqual(['日付', '時刻', 'サブタスク', 'メモ'])
    await click(tile('時刻')); expect(panel().querySelector('select')).toBeNull()
    await click(go()); await settle()
    expect(await made('発注')).not.toHaveProperty('timeMode')
  })
})

describe('サブタスク', () => {
  const T = { id: 'tp1', kind: 'checklist', name: '閉店', data: { items: [{ id: 'a', text: '火の元' }, { id: 'b', text: '施錠' }] }, sort: 1 }
  const open = () => show('サブタスク'), word = t => btn(t, sheet().querySelector('.wi-m'))
  const said = () => sheet().querySelector('[data-row=list] [role=status]')
  it('押すとすぐ書ける。チェック表から足しても書いた分は残り、取り消せる。この業務の中だけで直せる', async () => {
    await seed([T]); await mount(); await open()
    expect(document.activeElement).toBe(sheet().querySelector('[aria-label="サブタスクを書く"]'))
    await addItem('看板'); await click(word('チェック表から入れる')); await click(btn('閉店', sheet()))
    expect([said().textContent, itemTexts()]).toEqual(['「閉店」から2個入れました取り消す', ['看板', '火の元', '施錠']])
    await click(btn('取り消す', said())); expect(itemTexts()).toEqual(['看板'])
    await click(word('チェック表から入れる')); await click(btn('閉店', sheet())); await click(sheet().querySelector('[aria-label="看板を消す"]'))
    sheet().querySelector('.ie-h').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); await tick()
    await set(sheet().querySelectorAll('.ie-r input')[1], 'ガスの元栓'); await set(sheet().querySelectorAll('.ie-r input')[0], '  ')
    expect(itemTexts()).toEqual(['ガスの元栓'])
    await type(nameIn(), '閉店作業'); await click(go())
    expect(await made('閉店作業')).toMatchObject({ date: key(0), steps: [{ text: 'ガスの元栓', done: false }] })
  })
  it('書いたサブタスクは、名前を付けてチェック表として登録できる。同じ中身の表があれば出さない', async () => {
    await seed([T]); await mount(); await open(); await type(nameIn(), '開店準備'); await addItem('看板')
    const ask = vi.fn((_, initial) => initial); vi.stubGlobal('prompt', ask)
    await click(word('チェック表として登録')); await settle(); vi.unstubAllGlobals()
    expect(ask).toHaveBeenCalledWith(expect.stringContaining('チェック表の名前'), '開店準備')
    const { saveTemplateToD1 } = await import('../composables/useStore.js')
    expect(saveTemplateToD1).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'checklist', name: '開店準備', data: { items: [expect.objectContaining({ text: '看板' })] } }))
    expect([said().textContent, word('チェック表として登録').disabled]).toEqual(['チェック表「開店準備」に登録しました', true])
  })
  it('タスクのサブタスクは20個まで。黙って捨てずに止める', async () => {
    await seed([{ ...T, data: { items: Array.from({ length: 21 }, (_, i) => ({ id: `i${i}`, text: `項目${i}` })) } }])
    await mount(); await type(nameIn(), '大掃除'); await open(); await click(word('チェック表から入れる')); await click(btn('閉店', sheet()))
    expect([why(), go().disabled]).toEqual(['この業務のサブタスクは20個までです', true])
  })
  it('お気に入りから開くと、中身が入っている', async () => {
    await mount({ template: { id: 'tp', kind: 'routine', name: 'ゴミ出し', data: { repeat: 'weekly', repeatDays: '1,4', dueTimes: ['22:00'] } } })
    expect([title(), nameIn().value, chosen('曜日'), value('時刻')]).toEqual(['タスクを追加', 'ゴミ出し', ['月', '木'], '22:00'])
    leave(); await mount({ template: { id: 'tq', kind: 'routine', name: '開店', data: { repeat: 'daily', items: [{ text: '看板' }] } } })
    await show('サブタスク'); expect([nameIn().value, itemTexts()]).toEqual(['開店', ['看板']])
  })
})

describe('閉じる・下書き・同じ業務', () => {
  it('何も入れていなければそのまま閉じる。入れていれば確かめ、一時保存もできる', async () => {
    await mount(); await click(cancel()); expect(events).toEqual(['close'])
    leave(); await mount()
    await type(nameIn(), '揚げ油の交換')
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await click(cancel())
    expect(ask).toHaveBeenCalledTimes(1); expect(ask).toHaveBeenCalledWith('入れた内容を捨てて閉じますか？'); expect(events).toEqual([])
    ask.mockReturnValue(true); await click(cancel()); expect(events).toEqual(['close'])
  })
  it('打っている途中は端末に置き、登録で消える。白紙で開いても前の下書きは残る。自分のみは置かない', async () => {
    const { readDraft } = await import('../composables/workDraft.js'); await shop()
    await mount({ targets: { personal: vi.fn() } }); await type(nameIn(), '途中')
    expect(readDraft('auto')?.draft).toMatchObject({ name: '途中', kind: 'task' })
    leave(); await mount(); expect(readDraft('auto')?.draft.name).toBe('途中')
    leave(); await mount({ draft: readDraft('auto').draft }); expect(nameIn().value).toBe('途中')
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false); await click(cancel()); expect(ask, '続きから開いた中身も入力中').toHaveBeenCalled()
    await click(go()); expect(readDraft('auto')).toBeNull()
    leave(); await mount({ startKind: 'own', targets: { personal: vi.fn() } }); await type(nameIn(), '通院')
    expect(JSON.stringify(localStorage)).not.toContain('通院')
  })
  it('同じ業務があれば訊く。やめれば足さない（SYNC-1）。名前が空なら知らせる', async () => {
    await mount(); await type(nameIn(), '冷蔵庫の温度'); await click(go()); leave()
    await mount(); sheet().dispatchEvent(new Event('submit')); await tick(); expect(err()).toBe('名前を入れてください')
    await type(nameIn(), '冷蔵庫の温度')
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false); await click(go())
    expect(ask).toHaveBeenCalledWith(expect.stringContaining('「冷蔵庫の温度」はもうあります'))
    expect([(await tasks()).length, events, go().disabled]).toEqual([1, [], false])
    ask.mockReturnValue(true); await click(go()); expect(await tasks()).toHaveLength(2)
  })
})

describe('添付', () => {
  async function attach(...names) {
    await click(tile('その他'))
    const input = panel().querySelector('input[type=file]')
    Object.defineProperty(input, 'files', { configurable: true, value: names.map(n => new File(['x'], n)) })
    input.dispatchEvent(new Event('change')); await tick()
  }
  async function server() {
    const { apiFetch } = await import('../utils/api.js'), s = { sent: [], fail: true }; await shop()
    apiFetch.mockImplementation(async (path, o) => {
      if (!String(path).includes('/files')) return {}
      const n = o.body.get('file').name; s.sent.push([path, n])
      if (s.fail && n === 'b.pdf') throw new Error('offline')
      return { ok: true }
    })
    return s
  }
  it('送れなければ画面に残し、送り直しでは残りだけを送る（業務は1件のまま）', async () => {
    await features('taskOptions', 'extendedTasks'); await mount(); const s = await server()
    await type(nameIn(), '検品'); await attach('a.pdf', 'b.pdf', 'c.exe'); expect(sheet().textContent).toContain('c.exe：')
    await click(go()); await settle()
    expect(events).toEqual([]); expect(err()).toContain('業務は登録しました。添付1件')
    s.fail = false; await click(btn('添付を送り直す')); await settle()
    expect(s.sent.map(x => x[1])).toEqual(['a.pdf', 'b.pdf', 'b.pdf'])
    expect(events).toContain('close'); expect((await tasks()).filter(x => x.text === '検品')).toHaveLength(1)
  })
  it('繰り返しにも送る', async () => {
    await features('extendedTasks', 'ownFiles'); await mount({ startKind: 'repeat' }); const s = await server()
    await type(nameIn(), '点検'); await attach('a.pdf'); await click(go()); await settle()
    expect(s.sent[0][0]).toMatch(/^\/store\/SHOPAA\/tasks\/cl_[\w-]+\/files\?of=routine$/); expect(events).toContain('close')
  })
  it('登録した業務の id が分からなければ、二重に登録させず、開いて足すよう伝える', async () => {
    await features('ownFiles'); const personal = vi.fn(async () => true)
    await mount({ startKind: 'own', targets: { personal } }); await server()
    await type(nameIn(), '検温'); await attach('a.pdf'); await click(go()); await settle()
    expect(err()).toContain('登録した業務を開いて')
    await click(go()); await settle(); expect(personal).toHaveBeenCalledOnce(); expect(events).toContain('close')
  })
})

describe('自分のみ・複数人', () => {
  it('自分のみ: 名前・日付・繰り返しだけを、その一覧を持つ画面へ渡す', async () => {
    const personal = vi.fn(async () => 'p1')
    await mount({ startKind: 'own', targets: { personal } })
    expect([title(), tiles()]).toEqual(['自分のみを追加', ['日付']])
    await type(nameIn(), '通院'); await show('繰り返し'); await click(btn('毎週', panel())); await click(go())
    expect(personal).toHaveBeenCalledWith({ text: '通院', day: key(0), repeat: `weekly:${new Date().getDay()}` })
    expect(events[0]).toMatchObject({ kind: 'own' })
  })
  it('期間に対応した Worker では、自分のみ・複数人にも終わる日を付けて渡す', async () => {
    await staff(TEAM); await features('workPeriods')
    const personal = vi.fn(async () => 'p1'), send = vi.fn(async () => 'g1')
    await mount({ startKind: 'own', targets: { personal } })
    await type(nameIn(), '資格の勉強'); await pickDay('終わる日', key(4)); await click(go())
    expect(personal).toHaveBeenCalledWith({ text: '資格の勉強', day: key(0), repeat: 'once', end: key(4) })
    leave(); await mount({ targets: { group: send } })
    await type(nameIn(), '研修'); await show('担当'); await click(btn('人を選ぶ', group('担当'))); await click(btn('全員', group('担当する人'))); await pickDay('終わる日', key(2)); await click(go())
    expect(send).toHaveBeenCalledWith({ text: '研修', day: key(0), repeat: 'once', end: key(2), ids: ['s1', 's2', 'o'] })
  })
  it('複数人: 担当で2人以上を選ぶ。1人に戻せばタスク。繰り返しは対応する Worker だけ。保存できなければ残す', async () => {
    await staff(TEAM); const send = vi.fn(async () => false), person = async n => click(btn(n, group('担当する人')))
    await mount(); await show('担当'); await click(btn('人を選ぶ', group('担当'))); await person('佐藤'); await person('鈴木')
    expect(value('担当'), '保存先の無い画面では1人だけ').toBe('鈴木')
    leave(); await mount({ targets: { group: send } }); await show('担当'); await click(btn('人を選ぶ', group('担当'))); await person('佐藤'); await person('鈴木')
    expect([value('担当'), tiles()]).toEqual(['2人', ['日付', '担当']]); await show('日付'); expect(slot('繰り返し').disabled).toBe(true)
    await show('担当'); await person('鈴木'); expect([value('担当'), tiles()]).toEqual(['佐藤', ['日付', '時刻', '担当', 'サブタスク', 'メモ', 'その他'].filter(x => tiles().includes(x))]); expect(tiles()).toContain('時刻')
    leave(); await mount({ targets: { group: send, groupRepeat: true } })
    await type(nameIn(), '手順の確認'); await show('繰り返し'); await click(btn('毎日', panel())); await show('担当'); await click(btn('人を選ぶ', group('担当'))); await click(btn('全員', group('担当する人'))); await click(go())
    expect(send).toHaveBeenCalledWith({ text: '手順の確認', day: key(0), repeat: 'daily', ids: ['s1', 's2', 'o'] })
    expect([err(), events]).toEqual(['保存できませんでした。通信と内容を確認してください', []])
  })
  it('自分のみの時刻・メモ・サブタスク（対応する Worker だけ）: 入れて送り、直すときは元の中身が出る', async () => {
    await features('ownDetails'); const personal = vi.fn(async () => 'p1')
    await mount({ startKind: 'own', targets: { personal } }); await type(nameIn(), '通院')
    expect(tiles()).toEqual(['日付', '時刻', 'サブタスク', 'メモ'])
    await show('時刻'); expect(times()).toHaveLength(1); await type(times()[0], '09:00'); expect(times(), '終わりの時刻は無い').toHaveLength(1)
    await click(tile('メモ')); await type(panel().querySelector('textarea'), '保険証'); await click(go())
    expect(personal).toHaveBeenCalledWith({ text: '通院', day: key(0), repeat: 'once', time: '09:00', note: '保険証', steps: [] })
    leave(); await mount({ startAt: 'memo', targets: { personal }, editOwn: { text: '通院', day: key(0), repeat: 'daily', completed: [key(0)], time: '09:00', note: '保険証', steps: [{ id: 'x1', text: '受付' }] } })
    expect([panel().querySelector('textarea').value, value('時刻'), value('サブタスク')]).toEqual(['保険証', '09:00', '1個'])
    await type(panel().querySelector('textarea'), ''); await click(go())
    expect(personal).toHaveBeenLastCalledWith({ text: '通院', day: key(0), repeat: 'daily', time: '09:00', note: null, steps: [{ id: 'x1', text: '受付' }] })
  })
  it('自分のみの終わりの時刻と、複数人の時刻・メモ・サブタスク（0073 の Worker だけ）', async () => {
    await features('ownDetails', 'ownMore'); const personal = vi.fn(async () => 'p1')
    await mount({ startKind: 'own', targets: { personal } }); await type(nameIn(), '通院'); await show('時刻'); await type(times()[0], '09:00')
    await type(times()[1], '08:00'); expect(go().disabled).toBe(true); await type(times()[1], '10:00'); await click(go())
    expect(personal).toHaveBeenCalledWith(expect.objectContaining({ time: '09:00', endTime: '10:00' })); leave()
    await staff(TEAM); const many = vi.fn(async () => 'g1')
    const pick = async () => { await mount({ targets: { group: many } }); await type(nameIn(), '手順'); await show('担当'); await click(btn('人を選ぶ', group('担当'))); await click(btn('全員', group('担当する人'))) }
    await pick(); expect(tiles()).toEqual(['日付', '担当']); leave()
    await features('groupDetails'); await pick(); expect(tiles()).toEqual(['日付', '時刻', '担当', 'サブタスク', 'メモ'])
    await show('時刻'); await type(times()[0], '15:00'); await click(tile('メモ')); await type(panel().querySelector('textarea'), '新しい版で'); await click(go())
    expect(many).toHaveBeenCalledWith(expect.objectContaining({ text: '手順', time: '15:00', endTime: null, note: '新しい版で', steps: [] }))
  })
  it('担当を自分にして「ほかの人に見せない」を入れると自分のみ。外せば戻り、書いた時刻も残る', async () => {
    const { actorId } = await import('../composables/useDeviceId.js'); await staff([...TEAM, { id: actorId(), name: '高木' }]); const personal = vi.fn(async () => 'p1')
    await mount(); await show('担当'); expect(panel().querySelector('.wf-tg')).toBeNull(); leave()
    await mount({ targets: { personal } }); await type(nameIn(), '通院'); await show('時刻'); await type(times()[0], '09:00')
    await show('担当'); const hide = () => panel().querySelector('.wf-tg input')
    await check(hide()); expect([value('担当'), tiles(), title()]).toEqual(['自分のみ', ['日付', '担当'], 'タスクを追加'])
    await check(hide(), false); expect([value('担当').length > 0, value('時刻').startsWith('09:00')]).toEqual([true, true])
    await check(hide()); await show('繰り返し'); await click(btn('毎日', panel())); await click(go())
    expect(personal).toHaveBeenCalledWith({ text: '通院', day: key(0), repeat: 'daily' })
  })
})
