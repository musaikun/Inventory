// 在庫分析の中身: 要約・月の選び方・推移・分類別・前回差・ABC。分ける前と後で同じに動くことを見る。
import { describe, it, expect, afterEach, vi } from 'vitest'
vi.mock('../composables/askConfirm.js', async (orig) => (await import('../test-stubs/askConfirmBridge.js')).bridge(await orig()))
import { createApp, h, nextTick } from 'vue'

let app = null
let host = null
let ev = []

const it_ = (item, qty, unitPrice, category, unit = '個') =>
  ({ item, qty, unit, unitPrice, subtotal: unitPrice == null || qty == null ? null : qty * unitPrice, category })
const snap = (date, items, extra = {}) => ({ date, items, totalValue: items.reduce((s, i) => s + (i.subtotal ?? 0), 0), ...extra })

async function mount(snapshots, props = {}) {
  const { default: Dash } = await import('./ManagerDashboard.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({
    render: () => h(Dash, {
      snapshots, ...props,
      onClose: () => ev.push('close'),
      onViewSnapshot: s => ev.push(['view', s.date]),
      onFixPrices: () => ev.push('fix'),
    }),
  })
  app.mount(host)
  await nextTick()
}
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await nextTick() }
const $ = s => host.querySelector(s)
const $$ = s => [...host.querySelectorAll(s)]
const text = s => $(s)?.textContent.replace(/\s+/g, ' ').trim()
const card = title => $$('.dash-card').find(c => c.textContent.includes(title))
async function setRange(el, v) { el.value = String(v); el.dispatchEvent(new Event('input')); await nextTick() }

afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null; ev = []
  vi.resetModules()
})

const AUG = snap('2026-08-31', [
  it_('牛肉', 2, 2000, '肉'), it_('豚肉', 10, 500, '肉'), it_('トマト', 20, 80, '野菜'),
  it_('塩', 20, 100, null), it_('消えた品', 5, 400, '乾物'),
], { activeMs: 90 * 60000, participants: ['a', 'b'] })
const SEP = snap('2026-09-30', [
  it_('牛肉', 8, 2000, '肉'), it_('豚肉', 2, 500, '肉'), it_('トマト', 20, 80, '野菜'),
  it_('塩', 20, 100, null), it_('新しい品', 3, 1000, '乾物'), it_('未入力', null, 100, '乾物'),
], { activeMs: 45 * 60000, participants: ['a', 'b', 'c'], sessionId: 's9' })

describe('要約', () => {
  it('最新の月を選び、日付・曜日・前回比・時間・人数・品目数を出す', async () => {
    await mount([AUG, SEP])
    expect($('#dash-month').value).toBe('2026-09')
    expect(text('.dash-summary-date')).toBe('2026/9/30')
    expect(text('.dash-weekday')).toBe('水曜日')
    expect(text('.dash-designate')).toBe('2026年9月の月末在庫 ＝ 2026/9/30（水）を自動選択')
    expect(text('.dash-total')).toBe('¥23,600')
    expect(text('.dash-diff')).toBe('前回比 +9,000 （+62%）')
    expect($('.dash-diff').classList.contains('up')).toBe(true)
    expect($$('.dash-meta-item').map(e => e.textContent.trim())).toEqual(['45分', '3人', '5品目'])
  })

  it('月を切り替えると、その月と前の月で比べ直す（前の月が無ければ前回比を出さない）', async () => {
    await mount([AUG, SEP])
    const sel = $('#dash-month')
    expect([...sel.options].map(o => o.textContent)).toEqual([
      '2026年9月（実測 9/30 水） ¥23,600',
      '2026年8月（実測 8/31 月） ¥14,600',
    ])
    sel.value = '2026-08'; sel.dispatchEvent(new Event('change')); await nextTick()
    expect(text('.dash-summary-date')).toBe('2026/8/31')
    expect($('.dash-diff')).toBeNull()
    expect($$('.dash-meta-item').map(e => e.textContent.trim())).toEqual(['1時間30分', '2人', '5品目'])
    expect($('.dash-open')).toBeNull()
  })

  it('減ったときは − と down、取込の月は「・取込」、土日は色の class', async () => {
    await mount([
      snap('2026-07-31', [it_('牛肉', 10, 1000, '肉')]),
      snap('2026-08-29', [it_('牛肉', 5, 1000, '肉')], { source: 'import', activeMs: 20000 }),
    ])
    expect(text('.dash-diff')).toBe('前回比 −5,000 （-50%）')
    expect($('.dash-diff').classList.contains('down')).toBe(true)
    expect($('.dash-weekday').classList.contains('sat')).toBe(true)
    expect($('#dash-month').options[0].textContent).toBe('2026年8月（実測 8/29 土・取込） ¥5,000')
    expect($$('.dash-meta-item').map(e => e.textContent.trim())).toEqual(['1分未満', '1品目'])
  })

  it('記録に棚卸の ID があれば詳細へ行ける', async () => {
    await mount([AUG, SEP])
    await click($('.dash-open'))
    expect(ev).toEqual([['view', '2026-09-30']])
  })

  it('データが無ければ空の案内だけ', async () => {
    await mount([])
    expect(text('.dash-empty-title')).toBe('分析できるデータがありません')
    expect($('.dash-cards')).toBeNull()
  })

  it('ホームに埋め込むときはトップで戻るを出さず、分析の画面では出す', async () => {
    await mount([AUG, SEP], { embedded: true })
    expect($('.dash-embedded')).not.toBeNull()
    expect($('.dash-header')).toBeNull()
    await click(card('ABC分析'))
    expect(text('.dash-title')).toBe('ABC分析')
  })
})

describe('項目カードの中身', () => {
  it('推移・分類・前回差・ABC の数字', async () => {
    await mount([AUG, SEP])
    const val = t => card(t).querySelector('.dash-card-value').textContent
    const sub = t => card(t).querySelector('.dash-card-sub').textContent
    expect(val('推移')).toBe('2か月')
    expect(sub('推移')).toBe('8月 ¥14,600 → 9月 ¥23,600')
    expect(val('分類別')).toBe('肉 72%')
    expect(sub('分類別')).toBe('4分類・最多は肉')
    expect(val('前回差')).toBe('4件')
    expect(sub('前回差')).toBe('急増1・急減1・新規1・未入力1')
    expect(val('ABC')).toBe('A 1品目')
    expect(sub('ABC')).toBe('A品目で在庫金額の68%')
  })
})

describe('推移・分類別', () => {
  it('推移は古い順の棒、選んだ月を強調、高さは最大に対する割合', async () => {
    await mount([AUG, SEP])
    await click(card('推移'))
    expect(text('.dash-context')).toBe('2026年9月の月末在庫（2026/9/30）')
    expect($$('.dash-trend-label').map(e => e.textContent)).toEqual(['8月', '9月'])
    expect($$('.dash-trend-bar').map(e => e.style.height)).toEqual(['62%', '100%'])
    expect($$('.dash-trend-bar').map(e => e.classList.contains('sel'))).toEqual([false, true])
    expect(text('.dash-trend-note')).toBe('直近2回・選択中はハイライト')
  })

  it('分類別は金額の多い順、分類なしは未分類、棒は最大に対する幅', async () => {
    await mount([AUG, SEP])
    await click(card('分類別'))
    expect($$('.dash-genre-row').map(r => r.querySelector('.dash-genre-head').textContent.replace(/\s+/g, ' ').trim())).toEqual([
      '肉¥17,000 72%', '乾物¥3,000 13%', '未分類¥2,000 8%', '野菜¥1,600 7%',
    ])
    expect($$('.dash-genre-bar').map(e => e.style.width)).toEqual(['100%', '18%', '12%', '9%'])
  })
})

describe('前回差アラート', () => {
  const groupText = () => $$('.dash-alert-group').map(g => g.textContent.replace(/\s+/g, ' ').trim())

  it('金額で、急増・急減・新規・未入力を分けて出す', async () => {
    await mount([AUG, SEP])
    await click(card('前回差'))
    expect(groupText()).toEqual([
      '急増 1件牛肉¥4,000 → ¥16,000 ×4.0',
      '急減 1件豚肉¥5,000 → ¥1,000 ×0.2',
      '新規・復活 1件新しい品前回0 → ¥3,000',
      '今回未入力 1件消えた品前回 ¥2,000 → 未入力',
    ])
    expect($('.dash-alert-head.up')).not.toBeNull()
    expect(text('.dash-slider-val')).toBe('200%以上')
  })

  it('数量に切り替えると単位つき、しきい値と最小差で絞る', async () => {
    await mount([AUG, SEP])
    await click(card('前回差'))
    const [, qtyBtn] = $$('.dash-toggle button')
    await click(qtyBtn)
    expect(qtyBtn.classList.contains('on')).toBe(true)
    expect(groupText()).toEqual([
      '急増 1件牛肉2 → 8個 ×4.0',
      '急減 1件豚肉10 → 2個 ×0.2',
      '新規・復活 1件新しい品前回0 → 3個',
      '今回未入力 1件消えた品前回 5個 → 未入力',
    ])
    const [th, floor] = $$('.dash-slider')
    // 最小差ちょうどは残す（前回 5個 → 未入力）
    await setRange(floor, 5)
    expect(groupText()).toContain('今回未入力 1件消えた品前回 5個 → 未入力')
    await setRange(floor, 6)
    expect(groupText()).toEqual(['急増 1件牛肉2 → 8個 ×4.0', '急減 1件豚肉10 → 2個 ×0.2'])
    await setRange(th, 450)
    expect(groupText()).toEqual(['急減 1件豚肉10 → 2個 ×0.2'])
    await setRange(th, 500)
    expect(groupText()).toEqual(['急減 1件豚肉10 → 2個 ×0.2'])
    expect($$('.dash-slider-val')[0].textContent).toBe('500%以上')
    await setRange(floor, 9)
    expect(groupText()).toEqual([])
    expect(text('.dash-alert-empty')).toBe('しきい値を超える差はありません')
    // 戻って開き直しても、選んだ条件は残る
    await click($('.dash-back'))
    expect(card('前回差').querySelector('.dash-card-value').textContent).toBe('0件')
  })

  it('金額の最小差は円で出し、下げると小さな差も拾う', async () => {
    await mount([AUG, SEP])
    await click(card('前回差'))
    const floor = $$('.dash-slider')[1]
    expect($$('.dash-slider-val')[1].textContent).toBe('¥1,000以上')
    await setRange(floor, 5000)
    expect(groupText()).toEqual(['急増 1件牛肉¥4,000 → ¥16,000 ×4.0'])
  })

  it('並びは急増は倍率の大きい順・急減は小さい順・新規と未入力は多い順', async () => {
    await mount([
      snap('2026-08-31', [it_('A', 1, 1000), it_('B', 1, 1000), it_('C', 10, 1000), it_('D', 10, 1000), it_('E', 2, 1000), it_('F', 9, 1000)]),
      snap('2026-09-30', [it_('A', 3, 1000), it_('B', 5, 1000), it_('C', 4, 1000), it_('D', 1, 1000), it_('G', 2, 1000), it_('H', 7, 1000)]),
    ])
    await click(card('前回差'))
    const names = $$('.dash-alert-item').map(e => e.textContent)
    expect(names).toEqual(['B', 'A', 'D', 'C', 'H', 'G', 'F', 'E'])
  })

  it('単価が無ければ数量で比べ、金額は押せない', async () => {
    await mount([snap('2026-08-31', [it_('牛肉', 2, null)]), snap('2026-09-30', [it_('牛肉', 9, null)])])
    await click(card('前回差'))
    const [valBtn, qtyBtn] = $$('.dash-toggle button')
    expect(valBtn.disabled).toBe(true)
    expect(qtyBtn.classList.contains('on')).toBe(true)
    expect(text('.dash-toggle-note')).toBe('金額データがないため数量で比較')
    expect(groupText()).toEqual(['急増 1件牛肉2 → 9個 ×4.5'])
  })
})

describe('ABC分析', () => {
  it('累計70%まで A・90%まで B・残りが C。帯・凡例・A品目の一覧', async () => {
    await mount([AUG, SEP])
    await click(card('ABC'))
    expect($$('.dash-abc-bar').map(e => [e.textContent.trim(), e.style.flex.split(' ')[0]])).toEqual([
      ['A 68%', '68'], ['B 21%', '21'], ['C 11%', '11'],
    ])
    expect($$('.dash-abc-leg').map(e => e.textContent.trim())).toEqual([
      'A: 1品目（20%）→ ¥16,000', 'B: 2品目（40%）→ ¥5,000', 'C: 2品目（40%）→ ¥2,600',
    ])
    expect(text('.dash-abc-list-title')).toBe('A品目（重点管理・上位1件）')
    expect($$('.dash-abc-item').map(e => e.textContent.replace(/\s+/g, ''))).toEqual(['A牛肉¥16,000'])
  })

  it('累計がちょうど70%・90%の品目はそれぞれ A・B に入る', async () => {
    await mount([snap('2026-09-30', [it_('x', 7, 1000), it_('y', 2, 1000), it_('z', 1, 1000)])])
    await click(card('ABC'))
    expect($$('.dash-abc-leg').map(e => e.textContent.trim())).toEqual([
      'A: 1品目（33%）→ ¥7,000', 'B: 1品目（33%）→ ¥2,000', 'C: 1品目（33%）→ ¥1,000',
    ])
  })
})
