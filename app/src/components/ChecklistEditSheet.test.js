// チェック表だけを作る・直す（UX-001）: 確かめてから捨てる・項目の書き直しと並べ替え・書きかけも入れる
import { it, expect, beforeEach, afterEach, vi } from 'vitest'
vi.mock('../composables/askConfirm.js', async (orig) => (await import('../test-stubs/askConfirmBridge.js')).bridge(await orig()))
import { createApp, h } from 'vue'
import { tick, click, type, set, sheet, title, nameIn, go, cancel, itemTexts, addItem } from '../test-stubs/workForm.js'
vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useStore.js', async (orig) => ({ ...(await orig()), loadTemplatesFromD1: vi.fn(async () => null), saveTemplateToD1: vi.fn(async () => ({ ok: true })) }))

let app = null, host = null, events
async function mount(props = {}) {
  const { default: Edit } = await import('./ChecklistEditSheet.vue')
  host = document.createElement('div'); document.body.appendChild(host); events = []
  app = createApp({ render: () => h(Edit, { ...props, onClose: () => events.push('close'), onSaved: t => events.push(t) }) }); app.mount(host); await tick()
}
beforeEach(() => { localStorage.clear(); vi.resetModules(); localStorage.setItem('_device_name', '高木') })
afterEach(() => { app?.unmount(); host?.remove(); app = null; document.body.innerHTML = ''; vi.restoreAllMocks() })

it('空ならそのまま閉じ、作りかけなら確かめる', async () => {
  await mount(); expect([title(), go().disabled]).toEqual(['チェック表を追加', true])
  await click(cancel()); expect(events).toEqual(['close']); events.length = 0
  await type(nameIn(), '閉店チェック'); await addItem('ガスの元栓')
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false); await click(document.body.querySelector('.wf-bg'))
  expect(ask).toHaveBeenCalledWith('作りかけのチェック表を捨てて閉じますか？'); expect([events, itemTexts()]).toEqual([[], ['ガスの元栓']])
  ask.mockReturnValue(true); await click(cancel()); expect(events).toEqual(['close'])
})
it('項目を足す・書き直す・空にして消す・並べ替える。書きかけも入れて登録し、できた表を知らせる', async () => {
  await mount(); await type(nameIn(), '閉店チェック'); for (const t of ['ガスの元栓', 'レジ締め', '電気']) await addItem(t)
  await set(sheet().querySelectorAll('.ie-r input')[1], 'レジ締めと入金'); await set(sheet().querySelectorAll('.ie-r input')[2], ' ')
  sheet().querySelector('.ie-h').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); await tick()
  expect(itemTexts()).toEqual(['レジ締めと入金', 'ガスの元栓'])
  await type(sheet().querySelector('[aria-label="項目を書く"]'), '戸締まり'); await click(go())
  const { checklistTemplates } = await import('../composables/useTemplates.js')
  expect(checklistTemplates.value.map(t => [t.name, t.data.items.map(x => x.text)])).toEqual([['閉店チェック', ['レジ締めと入金', 'ガスの元栓', '戸締まり']]])
  expect(events).toEqual([expect.objectContaining({ id: checklistTemplates.value[0].id }), 'close'])
  const t = { ...checklistTemplates.value[0] }; app.unmount(); host.remove()
  await mount({ template: t }); expect([title(), go().textContent]).toEqual(['チェック表を編集', '保存']); await type(nameIn(), '閉店'); await click(go())
  expect(checklistTemplates.value.map(x => x.name)).toEqual(['閉店'])
})
