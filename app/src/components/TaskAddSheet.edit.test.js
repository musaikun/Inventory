// 業務の編集（登録と同じ画面）と、業務名の言葉から出す候補（UX-001）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
vi.mock('../composables/askConfirm.js', async (orig) => (await import('../test-stubs/askConfirmBridge.js')).bridge(await orig()))
import { createApp, h } from 'vue'
import { tick, click, type, sheet, btn, title, nameIn, go, cancel, err, group, chosen, tile, tiles, value, times, pickDay, itemTexts, addItem, show, slotValue } from '../test-stubs/workForm.js'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', ApiError: Error, apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useStore.js', async (orig) => ({ ...(await orig()), saveTaskToD1: vi.fn(async () => true), loadTasksFromD1: vi.fn(async () => []),
  saveChecklistToD1: vi.fn(async () => ({ ok: true })), loadChecklistsFromD1: vi.fn(async () => null), loadTemplatesFromD1: vi.fn(async () => null) }))

let app = null, host = null, events
async function mount(props = {}) {
  const { default: Sheet } = await import('./TaskAddSheet.vue')
  host = document.createElement('div'); document.body.appendChild(host); events = []
  app = createApp({ render: () => h(Sheet, { ...props, onClose: () => events.push('close'), onAdded: e => events.push(e) }) }); app.mount(host); await tick()
}
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.resetModules(); localStorage.setItem('_device_name', '高木'); localStorage.setItem('_actor_id', 'me') })
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = ''; vi.restoreAllMocks() })
const key = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const T = () => import('../composables/useTasks.js')
const features = async (...on) => { const m = await import('../composables/taskFeatures.js'); for (const k of on) m[k].value = true }

describe('タスク・進行中を直す', () => {
  it('今の中身で開き、種類・チェック表は出さない。同じ1件を直す', async () => {
    const { addTask, taskById, aliveTasks } = await T()
    const t = addTask(key(0), '見積もり', null, null, { note: '2社' })
    await mount({ editTaskOf: { ...t } })
    expect([title(), go().textContent, nameIn().value, value('メモ')]).toEqual(['タスクを編集', '保存', '見積もり', 'あり'])
    expect([btn('種類を変える', sheet()), sheet().querySelector('[data-row=list]')]).toEqual([undefined, null])
    await type(nameIn(), '見積もりを取る'); await click(btn('明日', group('日付')))
    await click(tile('時刻')); await type(times()[0], '15:00'); await click(tile('メモ')); await type(sheet().querySelector('textarea'), '3社'); await click(go())
    expect(taskById(t.id)).toMatchObject({ text: '見積もりを取る', date: key(1), dueTime: '15:00', note: '3社' }); expect(aliveTasks.value).toHaveLength(1)
    expect(events[0]).toMatchObject({ edited: true, name: '見積もりを取る' })
  })
  it('進行中は期限を変える・未定にする', async () => {
    const { addTask, taskById } = await T()
    const t = addTask(key(0), 'エアコンの修理', null, null, { progress: 'doing', deadline: key(2) })
    await mount({ editTaskOf: { ...t } })
    expect(title()).toBe('進行中を編集')
    await pickDay('いつまで', key(6)); await click(go()); expect(taskById(t.id)).toMatchObject({ deadline: key(6), progress: 'doing', date: key(0) })
    app.unmount(); host.remove(); await mount({ editTaskOf: { ...taskById(t.id) } })
    await show('いつまで'); await click(btn('未定', group('いつまで'))); await click(go())
    expect([taskById(t.id).deadline ?? null, taskById(t.id).progress]).toEqual([null, 'doing'])
  })
  it('期間のあるタスクは、進行中にせず期間のまま直す', async () => {
    const { addTask, taskById } = await T(), t = addTask(key(0), '床の張り替え', null, null, { deadline: key(2) })
    await mount({ editTaskOf: { ...t } }); expect(title()).toBe('タスクを編集')
    await pickDay('終わる日', key(4)); await click(go())
    expect([taskById(t.id).deadline, taskById(t.id).progress ?? null]).toEqual([key(4), null])
  })
  it('今の担当（全員・一覧にいない人）をその言葉で出す', async () => {
    (await import('../composables/useAuth.js')).staffNames.value = [{ id: 's1', name: '佐藤' }]
    const { addTask, taskById } = await T(), t = addTask('2099-01-05', '倉庫の確認', { mode: 'all' })
    await mount({ editTaskOf: { ...t } })
    await show('担当'); expect(chosen('担当')).toEqual(['全員']); await click(btn('未定', group('担当'))); await click(go()); expect(taskById(t.id).assign).toBe('none')
    app.unmount(); host.remove()
    await mount({ editTaskOf: { ...t, assign: 'person', assigneeId: 'zz', assigneeName: '田中' } })
    await show('担当'); expect([chosen('担当'), chosen('担当する人')]).toEqual([['人を選ぶ'], ['田中']])
  })
  it('意味を決めていない時刻は、選ばなければそのまま。時刻の無いものは開いただけでは変更にならない', async () => {
    await features('taskOptions'); const { addTask, taskById } = await T()
    const t = addTask(key(0), '面談', null, '15:00', { endTime: '16:00' })
    await mount({ editTaskOf: { ...t } }); await click(tile('時刻')); expect(times().map(x => x.value)).toEqual(['15:00', '16:00'])
    await type(nameIn(), '面談A'); await click(go()); await tick()
    expect(taskById(t.id)).toMatchObject({ text: '面談A', dueTime: '15:00', endTime: '16:00' }); expect(taskById(t.id).timeMode ?? null).toBeNull()
    app.unmount(); host.remove(); await mount({ editTaskOf: { ...addTask(key(0), '発注') } }); await click(tile('時刻')); await click(cancel()); expect(events).toEqual(['close'])
  })
})

describe('予定・自分のみを直す', () => {
  it('予定は終わる日まで直せる', async () => {
    const { addTask, taskById } = await T(), t = addTask(key(0), '改装', null, '10:00', { category: 'event', deadline: key(2) })
    await mount({ editEvent: { ...t } }); expect([title(), value('時刻'), slotValue('終わる日')]).toEqual(['予定を編集', '10:00', `${Number(key(2).slice(5, 7))}/${Number(key(2).slice(8))}`])
    await type(nameIn(), '店内改装'); await show('終わる日'); await click(btn('なし', group('終わる日'))); await click(go())
    expect([taskById(t.id).text, taskById(t.id).deadline ?? null]).toEqual(['店内改装', null])
  })
  it('一度でも済ませた自分のみは、名前だけを直す', async () => {
    const personal = vi.fn(async () => true), own = { text: '通院', day: '2026-12-01', repeat: 'weekly:2', completed: [] }
    await mount({ editOwn: { ...own, completed: ['2026-12-01'] }, targets: { personal } })
    expect([title(), group('日付'), tiles()]).toEqual(['自分のみを編集', null, []])
    await type(nameIn(), '通院（歯科）'); await click(go()); expect(personal).toHaveBeenCalledWith({ text: '通院（歯科）', day: '2026-12-01', repeat: 'weekly:2' })
    app.unmount(); host.remove(); await mount({ editOwn: own, targets: { personal } }); expect([tiles(), slotValue('繰り返し')]).toEqual([['日付'], '毎週 火'])
  })
})

describe('繰り返しを直す', () => {
  const cl = { id: 'c1', name: '朝の点検', items: [{ id: 'i1', text: '温度' }, { id: 'i2', text: 'レジ' }], repeat: 'daily', repeatDays: null, dueTimes: ['09:00'], startDate: '2026-01-01', assign: 'anyone', paused: false, carryFrom: '2026-01-05', updatedAt: 'v1' }
  async function open(extra = {}) {
    localStorage.setItem((await import('../utils/storageKeys.js')).STORAGE_KEYS.checklists, JSON.stringify({ lists: [{ ...cl, ...extra }], runs: {} }))
    vi.resetModules(); await features('routineOptions'); await mount({ editOf: { ...cl, ...extra } })
    const { saveChecklistToD1 } = await import('../composables/useStore.js'); saveChecklistToD1.mockClear(); return saveChecklistToD1
  }
  it('時刻・項目・名前を直す。持ち越しは今の設定のまま。止める・消すはこの画面に無い', async () => {
    const save = await open()
    expect([title(), chosen('繰り返し'), value('時刻'), value('その他')]).toEqual(['繰り返しを編集', ['毎日'], '09:00', '持ち越す'])
    expect([btn('一時停止', sheet()), btn('削除', sheet())]).toEqual([undefined, undefined])
    await click(tile('時刻')); await click(btn('時刻を追加', sheet())); await type(times()[1], '14:00')
    await show('サブタスク'); await click(sheet().querySelector('[aria-label="レジを消す"]')); await addItem('床'); expect(itemTexts()).toEqual(['温度', '床'])
    await type(nameIn(), '朝の点検2'); await click(go()); await tick()
    expect(save.mock.calls[0][0]).toMatchObject({ id: 'c1', name: '朝の点検2', carryOver: true, dueTimes: ['09:00', '14:00'], items: [{ id: 'i1' }, { text: '床' }] }); expect(save.mock.calls[0][0]).not.toHaveProperty('onlyDate')
  })
  it('1日だけなら、その日と元の版を送る。繰り返しも変えていたら止める', async () => {
    const save = await open(); await show('変える範囲'); await click(btn('1日だけ', sheet()))
    const day = sheet().querySelector('.rs select').value; await type(nameIn(), '短縮'); await click(go()); await tick()
    expect(save.mock.calls[0][0]).toMatchObject({ id: 'c1', onlyDate: day, name: '短縮', baseUpdatedAt: 'v1' })
    app.unmount(); host.remove(); const again = await open(); await show('変える範囲'); await click(btn('1日だけ', sheet())); await show('繰り返し'); await click(btn('毎月', group('繰り返し'))); await click(go()); await tick()
    expect(again).not.toHaveBeenCalled(); expect(err()).toContain('1日だけの変更では')
  })
  it('1回きりのチェック表は「繰り返しにする」で、毎日から始まる', async () => {
    const save = await open({ repeat: 'none', startDate: key(0), carryFrom: null }); expect(title()).toBe('タスクを編集')
    app.unmount(); host.remove(); await mount({ editOf: { ...cl, repeat: 'none', startDate: key(0) }, startKind: 'repeat' })
    expect([title(), chosen('繰り返し'), sheet().querySelector('.rs')]).toEqual(['繰り返しを編集', ['毎日'], null]); await click(go()); await tick()
    expect(save.mock.calls[0][0]).toMatchObject({ id: 'c1', repeat: 'daily' })
  })
})

describe('業務名の言葉から日付・時刻を入れる', () => {
  const texts = () => [...sheet().querySelectorAll('.hints button')].map(b => b.textContent)
  const said = () => sheet().querySelector('.hints span')?.textContent ?? ''
  const press = async t => click([...sheet().querySelectorAll('.hints button')].find(b => b.textContent === t))
  const leave = async () => { nameIn().dispatchEvent(new Event('blur')); await tick() }
  const md = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getMonth() + 1}/${d.getDate()}（${'日月火水木金土'[d.getDay()]}）` }
  it('書くと押さなくても入り、欄を離れると名前から消える。打っている間は名前を変えない', async () => {
    await features('taskOptions'); await mount(); await type(nameIn(), '明日 15時から業者と打ち合わせ')
    expect([chosen('日付'), value('時刻'), nameIn().value, said(), texts()]).toEqual([['明日'], '15:00から', '明日 15時から業者と打ち合わせ', `${md(1)}・15:00から`, ['元に戻す']])
    await type(nameIn(), '明後日 業者と打ち合わせ'); expect([value('時刻'), said()], '書き直せば入れ直す').toEqual(['', `${md(2)}`])
    await type(nameIn(), '業者と打ち合わせ'); expect([chosen('日付'), said()], '言葉を消せば戻る').toEqual([['今日'], ''])
    await type(nameIn(), '明日 業者と打ち合わせ'); await leave(); expect([chosen('日付'), nameIn().value]).toEqual([['明日'], '業者と打ち合わせ'])
    await type(nameIn(), '業者と打ち合わせ 2回目'); expect(chosen('日付'), '消したあとに書き足しても残る').toEqual(['明日'])
  })
  it('「元に戻す」で日付も名前も戻り、そのあとは押したときだけ入る', async () => {
    await mount(); await type(nameIn(), '明日の仕込み'); await leave(); expect(nameIn().value).toBe('仕込み')
    await press('元に戻す'); expect([chosen('日付'), nameIn().value, texts()]).toEqual([['今日'], '明日の仕込み', [`${md(1)}にする`]])
    await press(`${md(1)}にする`); expect([chosen('日付'), nameIn().value]).toEqual([['明日'], '仕込み'])
  })
  it('自分で決めた日付は変えない。カレンダーの日から足すときは候補だけ', async () => {
    await mount(); await type(nameIn(), '明日 発注'); await click(btn('今日', group('日付'))); await type(nameIn(), '明日 発注する')
    expect([chosen('日付'), texts()]).toEqual([['今日'], [`${md(1)}にする`]])
    app.unmount(); await mount({ date: key(3) }); await type(nameIn(), '明日 発注')
    expect(texts()).toEqual([`${md(1)}にする`])
  })
  it('「毎週…」は繰り返しに変わり、消せば戻る。登録する名前に言葉は残らない', async () => {
    await mount(); await type(nameIn(), '毎週月・木曜 ゴミ出し'); expect([title(), chosen('曜日')]).toEqual(['繰り返しを追加', ['月', '木']])
    await type(nameIn(), 'ゴミ出し'); expect(title()).toBe('タスクを追加')
    await type(nameIn(), '明日 ゴミ出し'); await click(go()); await tick()
    const { aliveTasks } = await T(); expect(aliveTasks.value.map(t => [t.text, t.date])).toEqual([['ゴミ出し', key(1)]])
  })
  it('午前か午後か分からなければ先の方を入れ、もう一方に変えられる。言葉が無ければ何もしない', async () => {
    await mount(); for (const v of ['今日の日報', '3日分の仕込み', 'ビールの発注']) { await type(nameIn(), v); expect([texts(), said()], v).toEqual([[], '']) }
    await type(nameIn(), '毎日 3時に検温'); expect([value('時刻'), texts()]).toEqual(['15:00', ['元に戻す', '3:00に']])
    await press('3:00に'); expect([value('時刻'), said(), texts()]).toEqual(['03:00', '毎日・3:00', ['元に戻す']])
  })
})
