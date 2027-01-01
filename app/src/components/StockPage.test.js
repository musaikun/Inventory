// 品目・在庫ページ：一覧に「＋」、1品目ずつ追加、行タップで品目シート → 情報を直す（User相談 2026-09-29）。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({
  HTTP_BASE: 'https://worker.test',
  apiFetch: vi.fn(async () => ({})),
  setAuthInvalidatedHandler: vi.fn(),
}))

let app = null, host = null, cfg, events

async function mount(props = {}) {
  const { default: Page } = await import('./StockPage.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  events = { openMaster: 0, startSession: 0 }
  app = createApp({ render: () => h(Page, {
    ...props,
    onOpenMaster: () => events.openMaster++, onStartSession: () => events.startSession++,
  }) })
  app.mount(host)
  for (let i = 0; i < 3; i++) await nextTick()
}
const tick = async () => { for (let i = 0; i < 3; i++) await nextTick() }
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
async function type(el, v) { el.value = v; el.dispatchEvent(new Event('input')); await tick() }
const btn = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(label))

beforeEach(async () => {
  localStorage.clear()
  vi.resetModules()
  const { useConfig } = await import('../composables/useConfig.js')
  cfg = useConfig()
  cfg.setEmptyList()
  await nextTick()
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null })

describe('品目が0件', () => {
  it('一覧の代わりに登録の入口を出す（1つずつ・ファイル・棚卸しながら）', async () => {
    await mount()
    expect(host.textContent).toContain('最初の品目を追加')
    await click(btn('ファイルからまとめて取込'))
    expect(events.openMaster).toBe(1)
    await click(btn('棚卸をしながら登録する'))
    expect(events.startSession).toBe(1)
    await click(btn('1つずつ追加'))
    expect(host.querySelector('[aria-label="品目を追加"][role="dialog"]')).not.toBeNull()
  })
})

describe('1品目ずつ追加', () => {
  beforeEach(() => { cfg.addItem('Pスライスベーコン', 420, '昼食材冷凍', 'p') })

  it('＋ → 名前だけで追加でき、名前だけ空になって続けて入れられる', async () => {
    await mount()
    await click(host.querySelector('.sp-fab'))
    await type(host.querySelector('#if-name'), 'トマト')
    await type(host.querySelector('#if-cat'), '野菜')
    await click(btn('追加して次へ'))
    expect(cfg.config.order).toContain('トマト')
    expect(cfg.config.categories['トマト']).toBe('野菜')
    expect(host.querySelector('#if-name').value).toBe('')
    expect(host.querySelector('#if-cat').value, 'ジャンルは続けて使う').toBe('野菜')
    expect(host.querySelector('.if-added').textContent).toContain('トマト')
    // 登録できたことをポップアップでも知らせる（棚卸の品目登録と同じ見た目）
    expect(document.body.querySelector('.toast[data-type="success"]').textContent).toBe('「トマト」を登録しました')
  })

  it('似た名前があれば1回止め、もう一度押せば別の品目として追加する', async () => {
    await mount()
    await click(host.querySelector('.sp-fab'))
    await type(host.querySelector('#if-name'), 'ベーコン')
    expect(host.querySelector('.if-similar').textContent).toContain('Pスライスベーコン')
    await click(btn('追加して次へ'))
    expect(cfg.config.order).not.toContain('ベーコン')
    await click(btn('別の品目として追加'))
    expect(cfg.config.order).toContain('ベーコン')
  })

  it('登録済みの名前は追加できない', async () => {
    await mount()
    await click(host.querySelector('.sp-fab'))
    await type(host.querySelector('#if-name'), 'Pスライスベーコン')
    expect(host.textContent).toContain('その名前は既に登録されています')
    expect(btn('追加して次へ').disabled).toBe(true)
  })
})

describe('一覧と品目シート', () => {
  beforeEach(() => { cfg.addItem('Pスライスベーコン', 420, '昼食材冷凍', 'p') })

  it('数字は根拠つきの見込みで、ここでは書き換えない。行タップ → 情報を直す', async () => {
    await mount()
    const cell = host.querySelector('.sp-cell')
    expect(cell.textContent).toContain('棚卸なし')
    expect(host.querySelector('.sp-cell input'), '一覧に数の入力欄は無い').toBeNull()

    const row = [...host.querySelectorAll('tr')].find(tr => tr.textContent.includes('Pスライスベーコン') && tr.querySelector('.sp-cell'))
    await click(row.querySelector('td'))
    expect(btn('編集する'), '「編集する」はやめた。項目を押して直す').toBeFalsy()
    const ask = await import('../composables/askConfirm.js')
    await click(host.querySelector('[data-field="unit"]'))
    expect(ask.confirmState.value.value).toBe('p')
    ask.confirmState.value.value = '袋'
    ask.answerConfirm(true); await tick()
    expect(cfg.config.units['Pスライスベーコン']).toBe('袋')
  })

  it('品目シートに「編集する」「非表示」のボタンは無い。名前も押して直す（User 2026-12-05）', async () => {
    await mount()
    const row = [...host.querySelectorAll('tr')].find(tr => tr.textContent.includes('Pスライスベーコン') && tr.querySelector('.sp-cell'))
    await click(row.querySelector('td'))
    expect(btn('非表示')).toBeFalsy()
    const ask = await import('../composables/askConfirm.js')
    await click(host.querySelector('.is-name.is-tap'))
    ask.confirmState.value.value = 'ベーコン'
    ask.answerConfirm(true); await tick(); await tick()
    expect(cfg.config.order).toContain('ベーコン')
    expect(host.querySelector('.is-name').textContent).toBe('ベーコン')
  })
})

// 品目シートの「入れる・減らす」→ 在庫の画面のテンキー → 下の帯で記録（D-050・以前は品目シートの中で登録）
describe('品目シートから入庫・出庫', () => {
  beforeEach(() => { cfg.addItem('Pスライスベーコン', 420, '昼食材冷凍', 'p') })
  const openSheet = async () => {
    const row = [...host.querySelectorAll('tr')].find(tr => tr.textContent.includes('Pスライスベーコン') && tr.querySelector('.sp-cell'))
    await click(row.querySelector('td'))
  }
  // 品目シートの「入れる/減らす」→ テンキーで数（期限）→ この数にする
  async function adjust(dir, digits, { exp = '' } = {}) {
    await openSheet()
    await click(btn(dir === 'in' ? '入れる' : '減らす'))
    for (const d of String(digits)) await click([...host.querySelectorAll('.sq .numpad-btn')].find(b => b.textContent === d))
    if (exp) {
      await click([...host.querySelectorAll('.sq-lot button')].find(b => b.textContent === '期限'))
      await type(host.querySelector('.sq-lot input'), exp)
    }
    await click(host.querySelector('.sq-btn.pri'))
  }
  const record = () => click(host.querySelector('.sp-bar-go'))

  it('入れる・減らすをテンキーで入れ、帯の「記録」で入庫と出庫を別々の記録にする', async () => {
    await mount()
    await openSheet()
    expect(host.querySelector('.is-adj')).not.toBeNull()
    await click(host.querySelector('.is-x'))
    await adjust('in', 6)
    expect(host.querySelector('.is-adj'), '品目シートは閉じてテンキーへ').toBeNull()
    await adjust('out', 2)   // 同じ品目は最後に入れた数（−2）になる
    await adjust('in', 6)
    const { useMovements } = await import('../composables/useMovements.js')
    expect(useMovements().getMovements()).toHaveLength(0)
    await record()
    expect(useMovements().getMovements().map(m => [m.type, m.lines[0].item, m.lines[0].qty])).toEqual([['in', 'Pスライスベーコン', 6]])
    await openSheet()
    expect(host.querySelector('.is-val').textContent, '在庫は理論在庫。棚卸が無ければ入出庫だけで +6').toContain('6')
    expect(host.querySelector('.is-cell.sel').textContent).toContain('+6')
  })

  it('明細の「取り消す」で記録から外れ、「取り消し済み」で残り、「元に戻す」で戻る', async () => {
    await mount()
    await adjust('in', 5)
    await record()
    await openSheet()
    await click([...host.querySelectorAll('.is-act')].find(b => b.textContent === '取り消す'))
    expect(host.querySelector('.is-ent.del').textContent).toContain('取り消し済み')
    const { useMovements } = await import('../composables/useMovements.js')
    expect(useMovements().getMovements()).toHaveLength(0)
    expect(useMovements().getAllMovements()[0].deletedAt).toBeTruthy()
    await click([...host.querySelectorAll('.is-act')].find(b => b.textContent === '元に戻す'))
    expect(useMovements().getMovements()).toHaveLength(1)
    expect(host.querySelector('.is-ent.del')).toBeNull()
  })

  it('入庫に期限を入れると、残っている日付と一覧の「期限」に出る（User決定 2026-10-27）', async () => {
    const { localDateKey } = await import('../utils/localDate.js')
    const d = new Date(); d.setDate(d.getDate() + 2)
    const exp = localDateKey(d)
    await mount()
    await adjust('in', 3, { exp })
    await record()
    const { useMovements } = await import('../composables/useMovements.js')
    expect(useMovements().getMovements()[0].lines[0]).toMatchObject({ lotDate: exp, lotKind: 'exp' })
    await openSheet()
    expect(host.querySelector('.is-date.soon').textContent).toContain('期限 あと2日')
    await click(host.querySelector('.is-x'))
    expect([...host.querySelectorAll('.sp-filter option')].find(o => o.textContent.startsWith('期限')).textContent).toContain('1')
    expect(host.querySelector('.sp-cell.exp-soon').textContent).toContain('期限 あと2日')
  })

  it('期限なしは仕入れ日（既定は今日）を入庫に持たせる', async () => {
    const { localDateKey } = await import('../utils/localDate.js')
    await mount()
    await adjust('in', 2)
    await record()
    const { useMovements } = await import('../composables/useMovements.js')
    expect(useMovements().getMovements()[0].lines[0]).toMatchObject({ lotDate: localDateKey(), lotKind: 'buy' })
    await openSheet()
    expect(host.querySelector('.is-dates').textContent).toContain('購入')
    await click(host.querySelector('.is-x'))
    expect([...host.querySelectorAll('.sp-filter option')].some(c => c.textContent.startsWith('期限')), '仕入れ日だけなら期限の絞り込みは出ない').toBe(false)
  })

  it('棚卸の最中は入出庫を出さない', async () => {
    ;(await import('../composables/stocktakeLock.js')).stocktakeState.value = 'open'
    await mount({ stocktakeOpen: true })
    await openSheet()
    expect(host.querySelector('.is-adj')).toBeNull()
    expect(host.querySelector('.is-locked').textContent).toContain('棚卸の最中')
  })
})

describe('完了の結果が確定するまで', () => {
  beforeEach(() => { cfg.addItem('Pスライスベーコン', 420, '昼食材冷凍', 'p') })

  it('品目の追加・変更はできない（＋を出さず、理由を出す）', async () => {
    const { completionUnknown } = await import('../composables/useSession.js')
    completionUnknown.value = true
    try {
      await mount()
      expect(host.querySelector('.sp-fab')).toBeNull()
      expect(host.querySelector('.sp-locked')?.textContent).toContain('確定するまで')
    } finally {
      completionUnknown.value = false
    }
  })
})
