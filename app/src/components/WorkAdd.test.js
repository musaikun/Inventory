// 業務の登録の入口（UX-001）: 何を追加するかを選ぶ・お気に入り・下書きの続き・登録した場所の知らせ
import { it, expect, beforeEach, afterEach, vi } from 'vitest'
vi.mock('../composables/askConfirm.js', async (orig) => (await import('../test-stubs/askConfirmBridge.js')).bridge(await orig()))
import { createApp, h } from 'vue'
import { tick, click, type, sheet, title, nameIn, go, chosen, btn, group } from '../test-stubs/workForm.js'
vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', ApiError: Error, apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useStore.js', async (orig) => ({ ...(await orig()), saveTaskToD1: vi.fn(async () => true), loadTasksFromD1: vi.fn(async () => []),
  loadTemplatesFromD1: vi.fn(async () => null), saveTemplateToD1: vi.fn(async () => ({ ok: true })) }))

let app = null, host = null, vm
async function mount() {
  const { default: WorkAdd } = await import('./WorkAdd.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(WorkAdd, { ref: x => { vm = x } }) }); app.mount(host); await tick()
}
const menu = () => document.body.querySelector('.wf:has(.wk-g)')
const pick = k => click(menu().querySelector(`[data-k="${k}"]`))
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.resetModules(); localStorage.setItem('_device_name', '高木') })
afterEach(() => { app?.unmount(); host?.remove(); app = null; document.body.innerHTML = '' })

it('種類は「何を」の3つだけ。日付を未定にすると「いつか」。入った場所を知らせる', async () => {
  await mount(); vm.choose({ personal: vi.fn(), notice: vi.fn() }); await tick()
  expect([...menu().querySelectorAll('.wk-g b')].map(x => x.textContent)).toEqual(['タスク', '予定', 'お知らせ', 'お気に入りから追加', '完了タスクをもう一度'])
  await pick('task'); await click(btn('未定', group('日付')))
  expect([menu(), title(), chosen('日付')]).toEqual([null, 'タスクを追加', ['未定']])
  await type(nameIn(), '棚の整理'); await click(go())
  expect([sheet(), document.body.querySelector('.toast').textContent]).toEqual([null, '「棚の整理」を「いつか」に登録しました'])
})
it('お気に入りから追加: 名前で探して選べば登録の画面。無ければ入れ方を伝え、戻れば選ぶところへ', async () => {
  await mount(); vm.choose(); await tick()
  await pick('fav'); expect(sheet().textContent).toContain('まだありません'); await click(btn('戻る')); expect(menu()).not.toBeNull(); await pick('fav')
  const T = await import('../composables/useTemplates.js')
  await T.addTemplate('task', '油の交換'); await T.addTemplate('task', '窓ふき'); await tick()
  await type(sheet().querySelector('input'), '油'); expect(sheet().querySelectorAll('.wi')).toHaveLength(1)
  await click(sheet().querySelector('.wi button'))
  expect([title(), nameIn().value]).toEqual(['タスクを追加', '油の交換'])
})
it('一時保存と入力途中の続きから書ける。店が変われば閉じる', async () => {
  const { shopCode } = await import('../composables/storeShopCode.js'), { saveDraft, readDraft } = await import('../composables/workDraft.js')
  shopCode.value = 'SHOPAA'
  await mount(); saveDraft('kept', { name: '引き継ぎ', kind: 'event' }); vm.choose(); await tick()
  expect(menu().querySelector('[aria-label="続きから"] .wi').textContent).toBe('引き継ぎ一時保存')
  await click(menu().querySelector('[aria-label="続きから"] button'))
  expect([title(), nameIn().value, readDraft('kept')]).toEqual(['予定を追加', '引き継ぎ', null])
  shopCode.value = 'SHOPBB'; await tick(); expect(sheet()).toBeNull()
})
it('完了タスクをもう一度: 新しい順に同じ名前は1件。選ぶと同じ中身・今日の日付で登録でき、元の記録は変わらない', async () => {
  await mount(); vm.choose(); await tick(); await pick('again')
  expect([title(), sheet().textContent.includes('まだありません')]).toEqual(['完了タスクをもう一度', true])
  const T = await import('../composables/useTasks.js'), F = await import('../composables/taskFeatures.js')
  F.taskOptions.value = true
  for (const note of ['前の', '今の']) {
    const t = T.addTask('2026-12-20', '棚の清掃', { mode: 'none' }, '09:00', { note, endTime: '10:00', timeMode: 'from', steps: [{ text: '上の段' }], deadline: '2026-12-21' })
    T.toggleTask(t.id); T.aliveTasks.value.find(x => x.id === t.id).doneAt = `2026-12-2${note === '今の' ? 1 : 0}T10:00:00+09:00`
  }
  T.addTask('2026-12-20', 'まだの業務'); await tick()
  const rows = () => [...sheet().querySelectorAll('.wi')].map(x => x.textContent)
  expect(rows()).toEqual(['棚の清掃12/21に完了 ・ 9:00'])
  await type(sheet().querySelector('input'), '油'); expect(rows()).toEqual([])
  await type(sheet().querySelector('input'), '清掃'); await click(sheet().querySelector('.wi button'))
  expect([title(), nameIn().value]).toEqual(['タスクを追加', '棚の清掃'])
  const before = T.aliveTasks.value.length; await click(go())
  const made = T.aliveTasks.value.filter(x => x.text === '棚の清掃' && !x.doneAt)
  expect([T.aliveTasks.value.length - before, made.length]).toEqual([1, 1])
  const { localDateKey } = await import('../utils/localDate.js')
  expect(made[0]).toMatchObject({ date: localDateKey(), dueTime: '09:00', endTime: '10:00', timeMode: 'from', note: '今の' })
  expect(made[0].steps.map(s => [s.text, !!s.done])).toEqual([['上の段', false]]); expect(made[0].deadline ?? null).toBeNull()
})
