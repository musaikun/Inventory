// 帳票とデータ管理: 権限が無ければ開かない。データ管理に、取り込む種類（品目・過去の納品・過去の棚卸）と書き出しを並べる
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, ref, defineComponent } from 'vue'
import { seen } from '../test-stubs/seen.js'

const H = vi.hoisted(() => ({ can: true, notified: [], delivery: [], stocktake: [], dismissed: 0, saved: 0 }))
vi.mock('../composables/useAuth.js', () => ({ can: () => H.can, denyMessage: p => `権限がありません（${p}）` }))
vi.mock('../composables/askConfirm.js', () => ({ notify: m => H.notified.push(m) }))
vi.mock('../composables/useDataImport.js', async () => {
  const { ref: r } = await import('vue')
  const st = {
    showDeliveryModal: r(false), deliveryCsv: r(''), deliveryFilename: r(''), importCtx: r({}), existingMovements: () => [],
    openDeliveryFromFile: f => H.delivery.push(f), closeDelivery: () => {}, onDeliveryImported: () => {}, downloadDeliveryTemplate: () => {},
    showStocktakeModal: r(false), stocktakePlan: r(null), stocktakeFilename: r(''),
    rowMapper: r(null), closeRowMapper: () => {}, applyRowMapping: () => {}, mapDeliveryColumns: () => {},
    pdfSetup: r(null), closePdfSetup: () => {}, applyPdfSetup: () => {},
    askRecipe: r(null), recipeName: r(''), savedRecipe: r(''),
    recipes: r([{ name: '業者A', for: 'delivery' }, { name: '業者B', for: 'delivery' }, { name: '業者C', for: 'delivery' }, { name: '月末表', for: 'stocktake' }, { name: '品目表' }]),
    confirmSaveRecipe: () => { H.saved++ }, dismissRecipe: () => { H.dismissed++ },
    openStocktakeFromFile: f => H.stocktake.push(f), closeStocktake: () => {}, setStocktakeResolution: () => {},
    confirmStocktakeImport: async () => ({}), undoStocktakeImport: async () => ({}),
  }
  H.st = st
  return { useDataImport: () => st }
})
const stub = (name, emits = []) => ({ default: defineComponent({ name, emits: ['close', ...emits], setup: (_, { emit }) => () => h('div', { class: `stub-${name}`, onClick: () => emit(emits[0] ?? 'close') }) }) })
vi.mock('./ReportsPage.vue', () => stub('ReportsPage'))
vi.mock('./ExportSheet.vue', () => stub('ExportSheet'))
vi.mock('./DeliveryImportModal.vue', () => stub('DeliveryImportModal'))
vi.mock('./PastStocktakeImportModal.vue', () => stub('PastStocktakeImportModal'))
vi.mock('./RowMapperModal.vue', () => stub('RowMapperModal'))
vi.mock('./PdfGridSetup.vue', () => stub('PdfGridSetup'))

let app = null, host = null
const tick = async () => { for (let i = 0; i < 3; i++) await nextTick() }
async function mount() {
  const { default: Port } = await import('./DataPort.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  const port = ref(null)
  app = createApp({ render: () => h(Port, { ref: port }) })
  app.mount(host); await tick()
  return port
}
afterEach(async () => {
  app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = ''
  Object.assign(H, { can: true, notified: [], delivery: [], stocktake: [], dismissed: 0, saved: 0 })
  H.st.askRecipe.value = null; H.st.savedRecipe.value = ''
  const { settingsSection } = await import('../composables/appMenuState.js'); settingsSection.value = null
})
const $ = s => document.querySelector(s)
const rows = () => [...document.querySelectorAll('.mm-row')].map(r => [r.querySelector('.mm-row-title').textContent, r.querySelector('.mm-row-sub').textContent.replace(/\s+/g, ' ').trim()])

beforeEach(async () => { (await import('../composables/stocktakeLock.js')).stocktakeState.value = 'none' })
describe('帳票とデータ管理', () => {
  it('データ管理: 取り込む種類と書き出しを並べる。覚えている読み方の名前を出す（3つ以上は「ほか」）', async () => {
    const port = await mount()
    port.value.open('data'); await tick()
    expect(rows()).toEqual([
      ['品目', 'CSV・Excel から（PDF はβ）・既存の品目は消えません'],
      ['過去の納品', 'CSV・Excel・PDF から（既定は入庫・種別列で出庫も） ・覚えている読み方: 業者A・業者B ほか1件'],
      ['過去の棚卸', 'CSV・Excel・PDF から。消費・適正在庫・発注の理論値に必要 ・覚えている読み方: 月末表'],
      ['Excel・CSV に書き出す', '品目・棚卸・発注・入出庫・業務の記録'],
    ])
    $('.mm-pick-close').click(); await tick()
    expect($('.mm-pick')).toBeNull()
  })

  it('棚卸の最中は過去の納品だけ押せない。理由を出し、?の説明は読める。終わると押せる', async () => {
    const { stocktakeState } = await import('../composables/stocktakeLock.js')
    stocktakeState.value = 'open'
    const port = await mount()
    port.value.open('data'); await tick()
    const row = i => document.querySelectorAll('.mm-row')[i]
    expect(row(1).getAttribute('aria-disabled')).toBe('true')
    expect(row(1).textContent).toContain('棚卸が終わると使えます')
    stocktakeState.value = 'unknown'; await tick()   // 読めていないときも開けない（User 2027-01-01）
    expect(row(1).getAttribute('aria-disabled')).toBe('true')
    expect(row(1).textContent).toContain('棚卸の状態を確認できません')
    expect([row(0), row(2)].map(r => r.getAttribute('aria-disabled'))).toEqual([null, null])
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    row(1).click(); await tick()
    expect(pick).not.toHaveBeenCalled()
    expect($('.mm-pick')).not.toBeNull()
    row(1).querySelector('.mm-help-btn').click(); await tick()
    expect($('.mm-help')).not.toBeNull()
    stocktakeState.value = 'none'; await tick()
    row(1).click(); await tick()
    expect(pick).toHaveBeenCalledTimes(1)
    pick.mockRestore()
  })

  it('権限が無ければ開かずに理由を出す', async () => {
    H.can = false
    const port = await mount()
    port.value.open('data'); await tick()
    expect($('.mm-pick')).toBeNull()
    expect(H.notified).toEqual(['権限がありません（item.admin）'])
  })

  it('「?」で説明を開け閉めする。品目は設定の取り込みへ', async () => {
    const { settingsSection } = await import('../composables/appMenuState.js')
    const port = await mount()
    port.value.open('data'); await tick()
    document.querySelectorAll('.mm-help-btn')[1].click(); await tick()
    expect($('.mm-help').textContent).toContain('過去の納品履歴')
    expect($('.mm-tmpl-link')).not.toBeNull()
    document.querySelectorAll('.mm-help-btn')[1].click(); await tick()
    expect($('.mm-help')).toBeNull()
    document.querySelectorAll('.mm-row')[0].click(); await tick()
    expect(settingsSection.value).toBe('import')
    expect($('.mm-pick')).toBeNull()
  })

  it('過去の納品・棚卸はファイルを選んで、選んだファイルを渡す', async () => {
    const port = await mount()
    const [dIn, sIn] = document.querySelectorAll('input[type="file"]')
    const clicks = []
    dIn.click = () => clicks.push('delivery'); sIn.click = () => clicks.push('stocktake')
    port.value.open('data'); await tick()
    document.querySelectorAll('.mm-row')[1].click(); await tick()
    port.value.open('data'); await tick()
    document.querySelectorAll('.mm-row')[2].click(); await tick()
    expect(clicks).toEqual(['delivery', 'stocktake'])
    const f = new File(['a,b'], 'nouhin.csv', { type: 'text/csv' })
    Object.defineProperty(dIn, 'files', { value: [f] }); dIn.dispatchEvent(new Event('change'))
    Object.defineProperty(sIn, 'files', { value: [] }); sIn.dispatchEvent(new Event('change'))
    expect(H.delivery).toEqual([f])
    expect(H.stocktake).toEqual([undefined])
  })

  it('書き出しはデータ管理から。閉じるとデータ管理へ戻る。帳票は帳票だけ', async () => {
    const port = await mount()
    port.value.open('data'); await tick()
    document.querySelectorAll('.mm-row')[3].click(); await tick()
    expect($('.mm-pick')).toBeNull()
    $('.stub-ExportSheet').click(); await tick()
    expect($('.mm-pick')).not.toBeNull()
    $('.mm-pick-close').click(); await tick()
    port.value.open('reports'); await tick()
    $('.stub-ReportsPage').click(); await tick()
    expect($('.stub-ReportsPage')).toBeNull()
  })

  it('取り込めたら読み方を覚えるか訊く。覚えたら知らせる', async () => {
    await mount()
    H.st.askRecipe.value = { filename: 'nouhin.csv' }; await tick()
    expect($('.mm-rec-f').textContent).toBe('nouhin.csv')
    $('.mm-rec-btns .btn-primary').click(); $('.mm-rec-btns .btn-secondary').click()
    expect([H.saved, H.dismissed]).toEqual([1, 1])
    H.st.askRecipe.value = null; H.st.savedRecipe.value = '業者A'; await tick()
    expect(seen($('.mm-rec-done'))).toBe('[check] 読み方「業者A」を覚えました')
  })
})
