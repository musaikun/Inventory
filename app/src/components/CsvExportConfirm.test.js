// 棚卸の CSV の書き出し（CsvExportConfirm.vue）: 未入力・在庫0があれば確認してから、無ければすぐ保存する。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, ref, reactive, nextTick } from 'vue'

const inventory = reactive({})
const config = reactive({ order: [] })
vi.mock('../composables/useInventory.js', () => ({ useInventory: () => ({ inventory, exportCSV: () => 'a,b' }) }))
vi.mock('../composables/useConfig.js', () => ({ useConfig: () => ({ config }) }))
const { default: CsvExportConfirm } = await import('./CsvExportConfirm.vue')

let app = null, host = null, saved = 0, clicks = 0
const api = ref(null), active = ref(true)
const sheet = () => host.querySelector('.modal-overlay')
const btn = (t) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(t))

beforeEach(() => {
  for (const k of Object.keys(inventory)) delete inventory[k]
  config.order = []
  saved = 0; clicks = 0; active.value = true
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL() {} })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => { clicks++ })
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(CsvExportConfirm, { ref: api, active: active.value, onSaved: () => { saved++ } }) })
  app.mount(host)
})
afterEach(() => { app.unmount(); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('CsvExportConfirm', () => {
  it('全部数えてあれば確認なしで保存する', async () => {
    config.order = ['トマト']; inventory['トマト'] = { qty: 3 }
    api.value.start()
    await nextTick()
    expect(sheet()).toBeNull()
    expect([clicks, saved]).toEqual([1, 1])
  })

  it('未入力・在庫0があれば確認を出す。「このまま保存」で保存', async () => {
    config.order = ['トマト', 'なす', 'きゅうり']; inventory['トマト'] = { qty: 0 }; inventory['なす'] = { qty: 2 }
    api.value.start()
    await nextTick()
    expect(sheet().textContent).toContain('きゅうり')
    expect(sheet().textContent).toContain('トマト')
    expect(saved).toBe(0)
    btn('このまま保存').click()
    await nextTick()
    expect(sheet()).toBeNull()
    expect([clicks, saved]).toEqual([1, 1])
  })

  it('「戻る」なら保存しない。棚卸の画面にいない間は確認を見せない', async () => {
    config.order = ['きゅうり']
    api.value.start()
    await nextTick()
    active.value = false
    await nextTick()
    expect(sheet()).toBeNull()
    active.value = true
    await nextTick()
    btn('戻る').click()
    await nextTick()
    expect(sheet()).toBeNull()
    expect(saved).toBe(0)
  })
})
