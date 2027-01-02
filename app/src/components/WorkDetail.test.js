// 業務の詳細（WorkStack で重なる画面・UX-001）: 帯のボタンの並びは業務によらず同じで、使えないものは押せない
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { localDateKey } from '../utils/localDate.js'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', ApiError: Error, apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useStore.js', async orig => ({
  ...(await orig()), saveTaskToD1: vi.fn(async () => true), loadTaskNotesFromD1: vi.fn(async () => []),
  saveChecklistToD1: vi.fn(async () => ({ ok: true })), saveMarkToD1: vi.fn(async () => ({ ok: true, result: null })), saveTemplateToD1: vi.fn(async () => ({ ok: true })),
}))
let app, works, adds
const today = localDateKey()
const tick = async () => { for (let i = 0; i < 8; i++) await nextTick(); await new Promise(r => setTimeout(r, 0)) }
const pages = () => [...document.querySelectorAll('.wp')]
const top = () => pages().at(-1)
const tile = k => top().querySelector(`[data-k=${k}]`)
const labels = () => [...top().querySelectorAll('.wd-g button > span')].map(b => b.textContent)
const sheet = () => document.querySelector('.ws')
const inSheet = t => [...sheet().querySelectorAll('button')].find(b => b.textContent.includes(t))
async function click(el) { el.click(); await tick() }
async function mount(lists = []) {
  localStorage.setItem('inventory_checklists_v1', JSON.stringify({ runs: {}, lists }))
  const { default: Stack } = await import('./WorkStack.vue')
  const host = document.createElement('div'); document.body.appendChild(host); adds = []
  app = createApp({ render: () => h(Stack, { ref: v => { works = v }, onAdd: r => adds.push(r) }) })
  app.mount(host); await tick()
}
beforeEach(() => { localStorage.clear(); localStorage.setItem('_shop_code', 'SHOPAA'); localStorage.setItem('_device_name', '高木'); vi.resetModules() })
afterEach(() => { app?.unmount(); app = null; document.body.innerHTML = '' })
const routine = (over = {}) => ({ id: 'c1', name: '開店チェック', items: [{ id: 'a', text: '照明' }, { id: 'b', text: '看板' }], repeat: 'daily', startDate: '2026-01-01', dueTimes: [], assign: 'anyone', ...over })
const open = async x => { works.open(x); await tick() }

describe('業務の詳細の帯', () => {
  it('タスク・進行中・いつか・予定で、12個の並びは同じ。2つめとメモだけ言い方が変わる', async () => {
    await mount()
    const T = await import('../composables/useTasks.js')
    const rest = ['記録', '編集', 'お気に入り', '繰り返し', 'チェック表', '設定', 'コピー', '終わらせる']
    const add = (date, name, o) => T.addTask(date, name, null, null, o).id
    for (const [id, want] of [
      [add(today, 'ゴミ出し'), ['済みにする', '日付を変える', 'リマインド', 'メモ', ...rest]],
      [add(today, '修理', { progress: 'doing' }), ['済みにする', '待ちにする', 'リマインド', '経過を書く', ...rest]],
      [add('', '棚の補修'), ['済みにする', '日付を変える', 'リマインド', 'メモ', ...rest]],
    ]) { await open({ type: 'task', id }); expect(labels()).toEqual(want) }
  })
  it('メモは帯から書く。書いたあとは本文に出て、そこから編集・追記できる（User 2027-01-01）', async () => {
    await mount()
    const T = await import('../composables/useTasks.js'), t = T.addTask(today, 'ゴミ出し')
    await open({ type: 'task', id: t.id })
    const memo = () => top().querySelector('.tm'), names = () => [...memo().querySelectorAll('.tm-h button')].map(b => b.textContent)
    expect(memo(), 'メモが無いうちは何も出さない').toBeNull()
    await click(tile('memo'))
    const ta = memo().querySelector('textarea'); ta.value = '裏口の鍵は棚'; ta.dispatchEvent(new Event('input')); await tick()
    await click(memo().querySelector('.tm-save'))
    expect(memo().textContent).toContain('裏口の鍵は棚')
    expect(memo().querySelector('textarea')).toBeNull()
    expect(names()).toEqual(['編集', '追記'])
    await click(tile('memo'))
    expect(memo().querySelector('textarea').getAttribute('aria-label')).toBe('メモに追記')
  })
  it('いつかの業務は、帯から今日にできる。「始める」のボタンは無い', async () => {
    await mount()
    const T = await import('../composables/useTasks.js'), t = T.addTask('', '棚の補修')
    await open({ type: 'task', id: t.id })
    expect(top().textContent).not.toContain('始める')
    await click(tile('later'))
    await click([...sheet().querySelectorAll('button')].find(b => b.textContent === '今日'))
    expect(T.taskById(t.id)).toMatchObject({ date: today })
    expect(T.taskById(t.id).progress ?? null).toBeNull()
    expect(sheet()).toBeNull()
  })
  it('帯は初めから全部出ていて、外を触っても閉じない。矢印で全部しまい、もう一度で出す', async () => {
    await mount()
    const T = await import('../composables/useTasks.js')
    await open({ type: 'task', id: T.addTask(today, 'ゴミ出し').id })
    const up = () => top().querySelector('.wd').classList.contains('up')
    expect(up()).toBe(true)
    expect(top().querySelectorAll('.wd-ex [data-k]')).toHaveLength(12)
    await click(top().querySelector('.wp-body'))
    expect(pages()).toHaveLength(1)
    expect(up()).toBe(true)
    await click(top().querySelector('.wd-grip'))
    expect(up()).toBe(false)
    expect(top().querySelector('.wd-ex').inert || top().querySelector('.wd-ex').hasAttribute('inert')).toBe(true)
    await click(top().querySelector('.wd-grip'))
    expect(up()).toBe(true)
  })
  it('済みにすると同じボタンで戻せる。進行中はサブタスクが残っていれば確かめる', async () => {
    await mount()
    const T = await import('../composables/useTasks.js'), A = await import('../composables/askConfirm.js')
    const a = T.addTask(today, 'ゴミ出し')
    await open({ type: 'task', id: a.id })
    await click(tile('done'))
    expect(T.taskById(a.id).doneAt).toBeTruthy()
    expect(tile('done').textContent).toContain('済みを戻す')
    const p = T.addTask(today, '修理', null, null, { progress: 'doing', steps: [{ id: 's', text: '電話', done: false }] })
    T.updateProgress(p.id, { steps: [{ id: 's', text: '電話', done: false }] })
    await open({ type: 'task', id: p.id })
    await click(tile('done'))
    expect(A.confirmState.value.title).toBe('サブタスクが終わっていません')
    expect(T.taskById(p.id).doneAt).toBeFalsy()
    A.answerConfirm(true); await tick()
    expect(T.taskById(p.id).doneAt).toBeTruthy()
    expect(top().querySelector('textarea[aria-label="経過"]')).toBeNull()
  })
  it('端末に残していない古い業務も、渡された中身で開く', async () => {
    await mount()
    works.open({ type: 'task', id: 'old' }, { id: 'old', text: '去年の大掃除', date: '2025-12-30', doneAt: '2025-12-30T09:00:00Z', doneBy: '佐藤', assign: 'anyone' }); await tick()
    expect(top().querySelector('h2').textContent).toContain('去年の大掃除')
    expect(tile('edit').disabled).toBe(true)
  })
})

describe('一覧とのつながり', () => {
  it('お気に入りに入れると「登録済み」。中身の画面へ進み、そこから業務へ、戻るで1枚ずつ戻る', async () => {
    await mount()
    const T = await import('../composables/useTasks.js')
    await open({ type: 'task', id: T.addTask(today, 'ゴミ出し').id })
    expect(tile('fav').textContent).toContain('入れる')
    await click(tile('fav')); await click(inSheet('お気に入りに入れる'))
    expect(tile('fav').textContent).toContain('登録済み')
    await click(tile('fav')); await click(inSheet('登録した内容を見る'))
    expect(pages()).toHaveLength(2)
    expect(top().getAttribute('aria-label')).toBe('お気に入り：ゴミ出し')
    expect(labels()).toEqual(['これで登録', '編集', 'お気に入りから外す'])
    await click([...top().querySelectorAll('.wi button')].find(b => b.textContent.includes('ゴミ出し')))
    expect(pages()).toHaveLength(3)
    await click(top().querySelector('.wd-back')); await click(top().querySelector('.wd-back'))
    expect(pages()).toHaveLength(1)
  })
  it('繰り返しにすると、元の業務の画面が閉じて、新しい繰り返しの詳細になる', async () => {
    await mount()
    const T = await import('../composables/useTasks.js')
    const t = T.addTask(today, '床みがき')
    await open({ type: 'task', id: t.id })
    await click(tile('repeat')); await click(inSheet('毎日'))
    await vi.waitFor(() => expect(top().getAttribute('aria-label')).toBe('繰り返し：床みがき'))
    expect(pages()).toHaveLength(1)
  })
  it('チェック表は項目が同じ業務とつながる', async () => {
    await mount([routine()])
    const P = await import('../composables/useTemplates.js')
    await P.saveChecklistTemplate(null, '開け方', [{ text: '照明' }, { text: '看板' }])
    await open({ type: 'routine', id: 'c1' })
    expect(tile('sheet').textContent).toContain('開け方')
    await open({ type: 'template', id: P.checklistTemplates.value[0].id })
    expect(top().textContent).toContain('使っている業務1件')
    expect(labels(), '業務を作る入口は持たない').toEqual(['編集', '削除する'])
  })
})

describe('繰り返しの詳細', () => {
  it('項目に✓を付ける。残りが2つ以上なら確かめてからまとめて済みにする', async () => {
    await mount([routine()])
    const A = await import('../composables/askConfirm.js')
    await open({ type: 'routine', id: 'c1' })
    expect(top().querySelector('.wp-sec h3').textContent).toBe('項目0 / 2')
    await click(tile('done'))
    expect(A.confirmState.value.title).toBe('残りの2項目も済みにしますか？')
    A.answerConfirm(false); await tick()
    expect(top().querySelector('.wp-sec h3').textContent).toBe('項目0 / 2')
    await click(top().querySelector('.wi[data-id=a] .wi-n'))
    expect(top().querySelector('.wi[data-id=a] .wi-n').getAttribute('aria-pressed')).toBe('true')
    await click(tile('done'))
    expect(tile('done').textContent).toContain('済みを戻す')
  })
  it('先の日は見るだけ。1日に何回もあるものは、開いた回から動かない', async () => {
    await mount([routine(), routine({ id: 'c2', name: '温度', items: [], dueTimes: ['10:00', '15:00'] })])
    const d = new Date(); d.setDate(d.getDate() + 1)
    await open({ type: 'routine', id: 'c1', date: localDateKey(d) })
    expect(tile('done').disabled).toBe(true)
    expect(top().textContent).toContain('その日になったら')
    await open({ type: 'routine', id: 'c2' })
    const on = () => top().querySelector('.slots [aria-pressed=true]').textContent
    expect(on()).toBe('10:00')
    await click(tile('done'))
    expect(on()).toBe('10:00 済み')
  })
  it('編集は登録の画面へ、記録はカレンダーと日ごとの記録へ', async () => {
    await mount([routine()])
    await open({ type: 'routine', id: 'c1' })
    await click(tile('edit'))
    expect(adds[0].editOf.id).toBe('c1')
    await click(tile('log')); await click(inSheet('月のカレンダー'))
    expect(document.querySelector('.rtr')).toBeTruthy()
    expect(sheet()).toBeNull()
  })
})
