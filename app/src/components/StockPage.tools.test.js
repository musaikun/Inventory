// 在庫タブの絞り込み（要補充・要確認・非表示）と並び替えのおすすめ（User決定 2026-10-03）。
// 管理タブの「整える・確認」をここへ移した。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({
  HTTP_BASE: '', WS_BASE: '',
  apiFetch: vi.fn(async () => ({})),
  setAuthInvalidatedHandler: vi.fn(),
}))

let app = null, host = null, cfg = null

const tick = async () => { for (let i = 0; i < 3; i++) await nextTick() }
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
async function type(el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); await tick() }
const btn = (root, label) => [...root.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(label))
// 絞り込みはプルダウン（2026-12-04）。以前のチップの押し方（もう一度押すと外れる）をまねる
const chip = label => {
  const o = [...host.querySelectorAll('.sp-filter option')].find(x => x.value && x.textContent.trim().startsWith(label))
  return o && { textContent: o.textContent, dispatchEvent: () => { const sel = host.querySelector('.sp-filter'); sel.value = sel.value === o.value ? '' : o.value; sel.dispatchEvent(new Event('change')) } }
}
const rowNames = () => [...host.querySelectorAll('.item-row')].map(r => r.dataset.item)

async function mountPage() {
  const { default: Page } = await import('./StockPage.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(Page, { embedded: true }) })
  app.mount(host)
  await tick()
  return host
}

beforeEach(async () => {
  localStorage.clear()
  vi.resetModules()
  const { useConfig } = await import('../composables/useConfig.js')
  cfg = useConfig()
  cfg.setEmptyList()
  cfg.addItem('トマト', 100, '野菜', '個')
  cfg.setItemExtras('トマト', { lotSize: '10個' })
  cfg.addItem('塩', 0, '', '')
  cfg.addItem('なす', 0, '', '')
  cfg.hideItem('なす')
})
afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null
})

describe('要補充', () => {
  it('発注点が1つも無ければチップを出さない。「すべて」のチップも無い', async () => {
    await mountPage()
    expect(host.querySelector('.sp-filter option').textContent).toContain('すべての品目')
    expect(chip('要補充')).toBeUndefined()
    expect(chip('情報不足')).toBeTruthy()
  })

  it('発注点を入れた品目だけを数え、件数を出す（在庫＝理論在庫で判定・発注点の無い品目は数えない）', async () => {
    const { useHistory } = await import('../composables/useHistory.js')
    useHistory().commitSnapshot({ date: '2026-11-01', savedAt: '2026-11-01T10:00:00.000Z', sessionId: 's-low',
      items: [{ item: 'トマト', qty: 2, unit: '個' }, { item: '塩', qty: 0, unit: '袋' }] })
    cfg.setReorderPoint('トマト', 3)
    await mountPage()
    expect(chip('要補充').textContent).toContain('1')
    await click(chip('要補充'))
    expect(rowNames()).toEqual(['トマト'])
    await click(host.querySelector('.sp-help .htp-b'))
    expect(document.body.textContent).toContain('発注点を設定した 1品目のうち')
    await click(host.querySelector('.sp-help .htp-b'))
    // もう一度押すと外れて、すべてに戻る
    await click(chip('要補充'))
    expect(rowNames()).toEqual(['トマト', '塩'])
    expect(host.textContent).not.toContain('品目 2 ・')
  })
})

describe('要補充は理論在庫で（PROD-001）', () => {
  it('棚卸の後に入庫すると要補充から外れ、出庫すると入る', async () => {
    const { useHistory } = await import('../composables/useHistory.js')
    const { useMovements } = await import('../composables/useMovements.js')
    useHistory().commitSnapshot({ date: '2026-11-01', savedAt: '2026-11-01T10:00:00.000Z', sessionId: 's-th',
      items: [{ item: 'トマト', qty: 2, unit: '個' }, { item: '塩', qty: 5, unit: '袋' }] })
    cfg.setReorderPoint('トマト', 3)
    cfg.setReorderPoint('塩', 3)
    useMovements().saveMovement({ type: 'in', date: '2026-11-02', lines: [{ item: 'トマト', qty: 4, unit: '個' }] })
    useMovements().saveMovement({ type: 'out', date: '2026-11-02', lines: [{ item: '塩', qty: 3, unit: '袋' }] })
    await mountPage()
    await click(chip('要補充'))
    expect(rowNames()).toEqual(['塩'])
  })
})

describe('情報不足', () => {
  it('空欄のある品目数（非表示は除く）を出し、絞ると理由が見える', async () => {
    await mountPage()
    expect(chip('情報不足').textContent).toContain('1')
    await click(chip('情報不足'))
    expect(rowNames()).toEqual(['塩'])
    expect(host.querySelector('.sp-cell-why').textContent).toContain('単位なし')
  })

  it('「まとめて直す」は無く、行をタップすると品目シートが開く', async () => {
    await mountPage()
    await click(chip('情報不足'))
    expect(btn(host, 'まとめて直す')).toBeUndefined()
    await click(host.querySelector('.item-row[data-item="塩"]'))
    expect(host.querySelector('.is-sheet, [role="dialog"]')).toBeTruthy()
  })

  it('しばらく数えていない品目も理由つきで出る', async () => {
    const { STORAGE_KEYS } = await import('../utils/storageKeys.js')
    const s = (id, date, saltQty) => ({
      sessionId: id, date, savedAt: `${date}T01:00:00Z`,
      items: [{ item: 'トマト', qty: 5, unit: '個', unitPrice: 100, subtotal: 500 }, { item: '塩', qty: saltQty, unit: '', unitPrice: 0, subtotal: 0 }],
    })
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify({
      s1: s('s1', '2026-08-01', 2), s2: s('s2', '2026-08-08', null), s3: s('s3', '2026-08-15', null), s4: s('s4', '2026-08-22', null),
    }))
    cfg.patchItem('塩', { unit: 'kg', lotSize: '1', price: 300, category: '調味料' })
    await mountPage()
    await click(chip('情報不足'))
    expect(host.querySelector('.sp-cell-why').textContent).toContain('しばらく数えていない')
  })
})

describe('非表示', () => {
  it('非表示の品目を並べ、その場で戻せる', async () => {
    await mountPage()
    expect(chip('非表示').textContent).toContain('1')
    await click(chip('非表示'))
    const row = host.querySelector('.hl-row')
    expect(row.textContent).toContain('なす')
    await click(btn(row, '戻す'))
    expect(cfg.config.hiddenItems).not.toContain('なす')
  })

  it('取込で除外した行は最後の入口から開いて品目にできる。登録済みの名前はボタンを出さない', async () => {
    cfg.loadFromCSV('品目名,単位\nキャベツ,玉\n小計,\nキャベツ,玉')
    await mountPage()
    await click(chip('非表示'))
    await click(host.querySelector('.hl-excl'))
    const rowOf = n => [...host.querySelectorAll('.hl-excl-body .hl-row')].find(r => r.querySelector('.hl-name').textContent === n)
    expect(rowOf('キャベツ').textContent).toContain('登録済み')
    await click(btn(rowOf('小計'), '品目にする'))
    expect(cfg.config.order).toContain('小計')
    expect(cfg.config.importExcluded.total).toBe(1)
    expect(host.textContent).toContain('「小計」を品目にしました')
  })

  it('全品目を削除すると除外の記録も消える', async () => {
    cfg.loadFromCSV('品目名,単位\n小計,\nキャベツ,玉')
    cfg.setEmptyList()
    expect(cfg.config.importExcluded).toBeNull()
  })
})

describe('並び替え', () => {
  it('ホームの表からは並び替えの追加（＋）・編集（✎）をしない（上の並び替えカードから行う）', async () => {
    cfg.setAxisName(0, '保管場所')
    await mountPage()
    expect(host.querySelector('.seg-add')).toBeNull()
    expect(host.querySelector('.seg-edit')).toBeNull()
  })
})

describe('操作の説明', () => {
  it('説明は最初は出さず、「?」を押すと開く（UI-006）', async () => {
    await mountPage()
    expect(document.body.textContent).not.toContain('棚卸の数に入庫・出庫を足し引きした数')
    await click(host.querySelector('.sp-help .htp-b'))
    expect(document.body.textContent).toContain('棚卸の数に入庫・出庫を足し引きした数')
  })
})
