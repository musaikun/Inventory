// 業務の登録の入口（UX-001）: 何を追加するかを選ぶ・お気に入り・チェック表だけ・下書きの続き・登録した場所の知らせ
import { it, expect, beforeEach, afterEach, vi } from 'vitest'
vi.mock('../composables/askConfirm.js', async (orig) => (await import('../test-stubs/askConfirmBridge.js')).bridge(await orig()))
import { createApp, h } from 'vue'
import { tick, click, type, sheet, title, nameIn, go, addItem, chosen, itemTexts } from '../test-stubs/workForm.js'
vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', ApiError: Error, apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useStore.js', async (orig) => ({ ...(await orig()), saveTaskToD1: vi.fn(async () => true), loadTasksFromD1: vi.fn(async () => []),
  loadTemplatesFromD1: vi.fn(async () => null), saveTemplateToD1: vi.fn(async () => ({ ok: true })) }))

let app = null, host = null, vm, opened
async function mount() {
  const { default: WorkAdd } = await import('./WorkAdd.vue')
  host = document.createElement('div'); document.body.appendChild(host); opened = []
  app = createApp({ render: () => h(WorkAdd, { ref: x => { vm = x }, onSheet: id => opened.push(id) }) }); app.mount(host); await tick()
}
const menu = () => document.body.querySelector('.wk-bg section')
const pick = k => click(menu().querySelector(`[data-k="${k}"]`))
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.resetModules(); localStorage.setItem('_device_name', '高木') })
afterEach(() => { app?.unmount(); host?.remove(); app = null; document.body.innerHTML = '' })

it('種類を選ぶと、その登録だけが開く。いつかは日付が未定のタスク。入った場所を知らせる', async () => {
  await mount(); vm.choose({ personal: vi.fn(), notice: vi.fn() }); await tick()
  expect([...menu().querySelectorAll('.wk-g b')].map(x => x.textContent)).toEqual(['タスク', '繰り返し', '進行中', '予定', 'いつか', '自分のみ', 'お気に入り', 'チェック表', 'お知らせ'])
  expect(menu().querySelector('[data-k=own]').textContent).toContain('ほかの人には見えない')
  await pick('someday')
  expect([menu(), title(), chosen('日付')]).toEqual([null, 'タスクを追加', ['未定']])
  await type(nameIn(), '棚の整理'); await click(go())
  expect([sheet(), document.body.querySelector('.toast').textContent]).toEqual([null, '「棚の整理」を「いつか」に登録しました'])
})
it('チェック表だけを作り、その表を開く', async () => {
  await mount(); vm.choose(); await tick(); await pick('sheet')
  expect(title()).toBe('チェック表を追加')
  await type(nameIn(), '閉店チェック'); await addItem('戸締まり'); await click(go())
  const { checklistTemplates } = await import('../composables/useTemplates.js')
  expect([sheet(), opened]).toEqual([null, [checklistTemplates.value[0].id]])
  vm.open({ checklist: { ...checklistTemplates.value[0] } }); await tick()
  expect([title(), nameIn().value]).toEqual(['タスクを追加', '閉店チェック'])
  await click(sheet().querySelector('[data-row=list]')); expect(itemTexts()).toEqual(['戸締まり'])
})
it('お気に入りが無ければ、入れ方を伝える。種類へ戻れる', async () => {
  await mount(); vm.choose(); await tick(); await pick('fav')
  expect(menu().textContent).toContain('まだありません')
  await click(menu().querySelector('.wk-x')); expect(menu().querySelector('h3').textContent).toBe('何を追加しますか')
})
it('一時保存と入力途中の続きから書ける。店が変われば閉じる', async () => {
  const { shopCode } = await import('../composables/storeShopCode.js'), { saveDraft, readDraft } = await import('../composables/workDraft.js')
  shopCode.value = 'SHOPAA'
  await mount(); saveDraft('kept', { name: '引き継ぎ', kind: 'event' }); vm.choose(); await tick()
  expect(menu().querySelector('.draft').textContent).toBe('一時保存の続きから引き継ぎ')
  await click(menu().querySelector('.draft'))
  expect([title(), nameIn().value, readDraft('kept')]).toEqual(['予定を追加', '引き継ぎ', null])
  shopCode.value = 'SHOPBB'; await tick(); expect(sheet()).toBeNull()
})
